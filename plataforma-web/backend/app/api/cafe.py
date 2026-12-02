"""Phase 6: café tables (occupancy), robot sessions (Robot sheet), single order, customer live feed."""
import csv
import io
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_session_factory
from ..models import AdapterEvent, CafeTable, Order, OrderEvent, Recipe, RobotEvent, RobotSession
from ..order_config import get_order_config
from ..realtime.manager import admin_feed, public_feed, public_order, publish_order
from ..robot.link import public_robot
from ..services.orders import record_event
from .admin_guard import require_admin
from .orders import order_json

router = APIRouter(tags=["cafe"])


# ====================================================================== tables
def table_json(t: CafeTable) -> dict:
    deliverable = get_order_config().table(t.number) is not None
    return {"number": t.number, "name": t.name, "seats": t.seats, "occupied": t.occupied,
            "deliverable": deliverable,                      # the robot has a route to it (MESA1..3)
            "available": deliverable and not t.occupied,     # a customer can choose it
            "distance_m": get_order_config().table(t.number).distance_m if deliverable else None,
            "updated_at": t.updated_at.isoformat() if t.updated_at else None}


def list_tables(db: Session) -> list[dict]:
    return [table_json(t) for t in db.scalars(select(CafeTable).order_by(CafeTable.number))]


@router.get("/tables")
async def get_tables(session_factory=Depends(get_session_factory)):
    def q():
        with session_factory() as db:
            return list_tables(db)
    return await run_in_threadpool(q)


class TableUpdate(BaseModel):
    occupied: bool


@router.put("/tables/{number}", dependencies=[Depends(require_admin)])
async def set_table(number: int, body: TableUpdate, session_factory=Depends(get_session_factory)):
    """Admin toggle. Pushed at once to admin and customer pages (tables.updated)."""
    def upd():
        with session_factory() as db:
            t = db.get(CafeTable, number)
            if t is None:
                raise HTTPException(404, f"table {number} not found")
            t.occupied = body.occupied
            db.commit()
            return list_tables(db)
    tables = await run_in_threadpool(upd)
    await admin_feed.broadcast("tables.updated", {"tables": tables})
    await public_feed.broadcast("tables.updated", {"tables": tables})
    return tables


def table_is_occupied(db: Session, number: int) -> bool:
    t = db.get(CafeTable, number)
    return bool(t and t.occupied)


# ====================================================================== single order (customer)
@router.get("/orders/{order_id}/progress")
async def order_progress(order_id: int, session_factory=Depends(get_session_factory)):
    """What the customer's progress page shows (no other customers' data)."""
    def q():
        with session_factory() as db:
            o = db.get(Order, order_id)
            if o is None:
                raise HTTPException(404, "order not found")
            out = public_order(order_json(o))
            # 6.1: pending orders created before this one (so only the next customer sees "ready")
            out["ahead"] = db.query(Order).filter(
                Order.dispatched_at.is_(None), Order.id < o.id,
                Order.status.in_(get_order_config().dispatch_from)).count() if o.dispatched_at is None else 0
            return out
    return await run_in_threadpool(q)


# ====================================================================== customer live feed
@router.websocket("/ws/public")
async def public_ws(websocket: WebSocket, session_factory=Depends(get_session_factory)):
    """Customer pages: tables + their order's progress + robot/adapter state names."""
    await websocket.accept()
    public_feed.add(websocket)
    try:
        def snap():
            with session_factory() as db:
                return list_tables(db)
        await public_feed.send(websocket, "tables.updated", {"tables": await run_in_threadpool(snap)})
        await public_feed.send(websocket, "robot.progress", public_robot(websocket.app.state.robot_link.status()))
        await public_feed.send(websocket, "adapter.progress", {"state": websocket.app.state.adapter.fsm.state})
        while True:
            await websocket.receive_text()          # pings; nothing else is accepted
            await public_feed.send(websocket, "pong", {})
    except WebSocketDisconnect:
        pass
    finally:
        public_feed.remove(websocket)


# ====================================================================== robot sessions (Robot sheet)
def _tz() -> ZoneInfo:
    return ZoneInfo(settings.export_tz)


class SessionIn(BaseModel):
    day: date
    shift_start: datetime | None = None
    shift_end: datetime | None = None
    recharges: int = Field(default=0, ge=0, le=50)
    recharge_min: float = Field(default=0, ge=0, le=1440)
    downtime_min: float = Field(default=0, ge=0, le=1440)
    notes: str | None = Field(default=None, max_length=300)


def session_json(s: RobotSession) -> dict:
    return {"id": s.id, "day": s.day.isoformat(),
            "shift_start": s.shift_start.isoformat() if s.shift_start else None,
            "shift_end": s.shift_end.isoformat() if s.shift_end else None,
            "recharges": s.recharges, "recharge_min": s.recharge_min, "downtime_min": s.downtime_min,
            "notes": s.notes}


@router.get("/sessions")
async def get_sessions(session_factory=Depends(get_session_factory)):
    def q():
        with session_factory() as db:
            return [session_json(s) for s in db.scalars(select(RobotSession).order_by(RobotSession.day.desc(),
                                                                                       RobotSession.id.desc()))]
    return await run_in_threadpool(q)


@router.post("/sessions", status_code=201, dependencies=[Depends(require_admin)])
async def add_session(body: SessionIn, session_factory=Depends(get_session_factory)):
    def ins():
        with session_factory() as db:
            s = RobotSession(**body.model_dump())
            db.add(s)
            db.commit()
            db.refresh(s)
            return session_json(s)
    return await run_in_threadpool(ins)


@router.delete("/sessions/{session_id}", status_code=204, dependencies=[Depends(require_admin)])
async def delete_session(session_id: int, session_factory=Depends(get_session_factory)):
    def rm():
        with session_factory() as db:
            s = db.get(RobotSession, session_id)
            if s is None:
                raise HTTPException(404, "session not found")
            db.delete(s)
            db.commit()
    await run_in_threadpool(rm)
    return Response(status_code=204)


DOWNTIME_EXCLUDED = ("PAUSA", "OBSTACULO")       # 07_datos_dashboard: not counted as failure downtime


def suggest_for_day(db: Session, day: date) -> dict:
    """From robot_events of that local day: InicioTurno = first time the robot reached ESPERANDO_ORDEN;
    MinParoFalla = minutes in DETENIDO (except PAUSA/OBSTACULO) or ERROR."""
    tz = _tz()
    start = datetime.combine(day, time.min, tz)
    end = start + timedelta(days=1)
    evs = db.scalars(select(RobotEvent).where(RobotEvent.event_type == "TRANSICION",
                                              RobotEvent.received_at >= start, RobotEvent.received_at < end)
                     .order_by(RobotEvent.received_at, RobotEvent.id)).all()
    first_ready = next((e.received_at for e in evs if (e.fields or {}).get("a") == "ESPERANDO_ORDEN"), None)
    down, since = 0.0, None
    for e in evs:
        f = e.fields or {}
        failing = (f.get("a") == "ERROR" or
                   (f.get("a") == "DETENIDO" and f.get("causa") not in DOWNTIME_EXCLUDED))
        if failing and since is None:
            since = e.received_at
        elif not failing and since is not None:
            down += (e.received_at - since).total_seconds()
            since = None
    if since is not None:
        down += (min(end, datetime.now(tz)) - since).total_seconds()
    return {"day": day.isoformat(), "shift_start": first_ready.isoformat() if first_ready else None,
            "downtime_min": round(down / 60, 1), "transitions": len(evs)}


@router.get("/sessions/suggest")
async def suggest(day: date, session_factory=Depends(get_session_factory)):
    def q():
        with session_factory() as db:
            return suggest_for_day(db, day)
    return await run_in_threadpool(q)


@router.get("/export/robot.csv")
async def export_robot(session_factory=Depends(get_session_factory)):
    """Robot.csv (07_datos_dashboard): Fecha, InicioTurno, FinTurno, Recargas, MinRecarga, MinParoFalla,
    Observaciones. Local time, UTF-8 with BOM."""
    tz = _tz()

    def build():
        with session_factory() as db:
            rows = db.scalars(select(RobotSession).order_by(RobotSession.day, RobotSession.id)).all()
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\r\n")
        w.writerow(["Fecha", "InicioTurno", "FinTurno", "Recargas", "MinRecarga", "MinParoFalla", "Observaciones"])
        hm = lambda d: d.astimezone(tz).strftime("%Y-%m-%d %H:%M:%S") if d else ""
        for s in rows:
            w.writerow([s.day.isoformat(), hm(s.shift_start), hm(s.shift_end), s.recharges,
                        f"{s.recharge_min:.0f}", f"{s.downtime_min:.1f}", s.notes or ""])
        return "﻿" + buf.getvalue()

    body = await run_in_threadpool(build)
    return Response(content=body.encode("utf-8"), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="Robot.csv"'})


# ====================================================================== robot FSM transitions (Robot tab)
@router.get("/robot/transitions")
async def robot_transitions(minutes: int = 120, limit: int = 200, session_factory=Depends(get_session_factory)):
    """Robot state-machine transitions (EVT TRANSICION), newest first, as received by the platform."""
    minutes, limit = max(1, min(minutes, 1440)), max(1, min(limit, 1000))

    def q():
        since = datetime.now(_tz()) - timedelta(minutes=minutes)
        with session_factory() as db:
            rows = db.scalars(select(RobotEvent).where(RobotEvent.event_type == "TRANSICION",
                                                       RobotEvent.received_at >= since)
                              .order_by(RobotEvent.received_at.desc(), RobotEvent.id.desc()).limit(limit)).all()
            return [{"id": e.id, "at": e.received_at.isoformat(), "from_state": (e.fields or {}).get("de"),
                     "to_state": (e.fields or {}).get("a"), "cause": (e.fields or {}).get("causa"),
                     "robot_msg_id": e.robot_msg_id, "order_id": e.order_id} for e in rows]
    return await run_in_threadpool(q)


# ====================================================================== 6.1 admin PIN check
@router.get("/admin/check", dependencies=[Depends(require_admin)])
async def admin_check():
    """200 if the X-Admin-Pin header is right (or no PIN is configured)."""
    return {"ok": True, "pin_required": bool(settings.admin_pin)}


# ====================================================================== 6.1 cancel a pending order
@router.post("/orders/{order_id}/cancel", dependencies=[Depends(require_admin)])
async def cancel_order(order_id: int, session_factory=Depends(get_session_factory)):
    """Only orders that were never sent to the robot. A trip in progress is cancelled on the robot, not here."""
    def upd():
        with session_factory() as db:
            o = db.get(Order, order_id, with_for_update=True)
            if o is None:
                raise HTTPException(404, "order not found")
            if o.dispatched_at is not None or o.robot_msg_id is not None:
                raise HTTPException(409, "already sent to the robot: it can't be cancelled here")
            if o.status not in get_order_config().dispatch_from:
                raise HTTPException(409, f"status {o.status} can't be cancelled")
            record_event(db, o, "CANCELADA", "cancelled_by_admin", "admin")
            db.commit()
            db.refresh(o)
            return order_json(o)
    payload = await run_in_threadpool(upd)
    await publish_order("order.updated", payload)
    return payload


# ====================================================================== 6.1 recipes (calibration)
def catalog_with_recipes(db: Session):
    cfg = get_order_config()
    rec = {r.product_code: r for r in db.scalars(select(Recipe))}
    prods = [p.model_copy(update={"nominal_weight_g": rec[p.code].nominal_weight_g,
                                  "tolerance_g": rec[p.code].tolerance_g}) if p.code in rec else p
             for p in cfg.products]
    return cfg.model_copy(update={"products": prods})


OUTLIER_BAND_G = 40.0      # 6.2: cups further than this from the median are not that recipe (test objects,
                           # another product placed by mistake, empty cup...): excluded from the statistics
TOL_MIN_G, TOL_MAX_G = 0.5, 50.0
WEIGHT_MIN_G, WEIGHT_MAX_G = 50.0, 1500.0   # 1500 g = top of the adapter's plausible range


def _stats(raw: list[float]) -> dict:
    if not raw:
        return {"n": 0, "excluded": 0, "mean": None, "sd": None, "min": None, "max": None}
    med = sorted(raw)[len(raw) // 2]
    vals = [v for v in raw if abs(v - med) <= OUTLIER_BAND_G]
    n = len(vals)
    m = sum(vals) / n
    sd = (sum((v - m) ** 2 for v in vals) / (n - 1)) ** 0.5 if n > 1 else 0.0
    return {"n": n, "excluded": len(raw) - n, "mean": round(m, 1), "sd": round(sd, 2),
            "min": min(vals), "max": max(vals)}


@router.get("/recipes")
async def get_recipes(session_factory=Depends(get_session_factory)):
    """Reference weight per product (calibrated or default) + statistics of the real load weights
    (stable cup weight at the base) of the last 30 trips of that product, and a suggested tolerance."""
    def q():
        with session_factory() as db:
            rec = {r.product_code: r for r in db.scalars(select(Recipe))}
            out = []
            for p in get_order_config().products:
                vals = [v for (v,) in db.query(Order.load_weight_g).filter(
                    Order.product_code == p.code, Order.load_weight_g.is_not(None))
                    .order_by(Order.id.desc()).limit(30)]
                st = _stats(vals)
                r = rec.get(p.code)
                out.append({"code": p.code, "name": p.name,
                            "nominal_weight_g": r.nominal_weight_g if r else p.nominal_weight_g,
                            "tolerance_g": r.tolerance_g if r else p.tolerance_g,
                            "source": "calibrated" if r else "default",
                            "samples": r.samples if r else None,
                            "updated_at": r.updated_at.isoformat() if r and r.updated_at else None,
                            "measured": st,
                            # 3 sigma of the real cups, within [3 g, TOL_MAX_G] (HX711 noise + lid variation)
                            "suggested_tolerance_g": round(min(max(3 * st["sd"], 3.0), TOL_MAX_G), 1)
                            if st["n"] >= 3 else None,
                            "limits": {"weight_min_g": WEIGHT_MIN_G, "weight_max_g": WEIGHT_MAX_G,
                                       "tol_min_g": TOL_MIN_G, "tol_max_g": TOL_MAX_G}})
            return out
    return await run_in_threadpool(q)


class RecipeIn(BaseModel):
    nominal_weight_g: float = Field(ge=WEIGHT_MIN_G, le=WEIGHT_MAX_G)
    tolerance_g: float = Field(ge=TOL_MIN_G, le=TOL_MAX_G)
    samples: int | None = Field(default=None, ge=0, le=10000)


@router.put("/recipes/{code}", dependencies=[Depends(require_admin)])
async def put_recipe(code: str, body: RecipeIn, session_factory=Depends(get_session_factory)):
    if not any(p.code == code for p in get_order_config().products):
        raise HTTPException(404, f"unknown product {code}")

    def upd():
        with session_factory() as db:
            r = db.get(Recipe, code) or Recipe(product_code=code)
            r.nominal_weight_g, r.tolerance_g, r.samples = body.nominal_weight_g, body.tolerance_g, body.samples
            db.add(r)
            db.commit()
    await run_in_threadpool(upd)
    return await get_recipes(session_factory)


@router.delete("/recipes/{code}", dependencies=[Depends(require_admin)])
async def reset_recipe(code: str, session_factory=Depends(get_session_factory)):
    """Back to the order_config.json default."""
    def rm():
        with session_factory() as db:
            r = db.get(Recipe, code)
            if r is not None:
                db.delete(r)
                db.commit()
    await run_in_threadpool(rm)
    return await get_recipes(session_factory)


# ====================================================================== 6.1 demo reset
DEFAULT_TABLES = {1: False, 2: False, 3: False, 4: True}     # T4 occupied (no robot route)


def demo_reset(db: Session) -> dict:
    """Clean slate for a demonstration: deletes orders, their events and the adapter decisions, restarts
    folios at P-0001 and resets table occupancy. KEEPS robot_events (unlinked from orders), scale
    readings, robot sessions and calibrated recipes."""
    n = db.query(Order).count()
    db.query(RobotEvent).filter(RobotEvent.order_id.is_not(None)).update({RobotEvent.order_id: None})
    db.query(AdapterEvent).delete()
    db.query(OrderEvent).delete()
    db.query(Order).delete()
    db.execute(text("SELECT setval(pg_get_serial_sequence('orders', 'id'), 1, false)"))
    for t in db.scalars(select(CafeTable)):
        t.occupied = DEFAULT_TABLES.get(t.number, False)
    db.commit()
    return {"orders_deleted": n}


class ResetIn(BaseModel):
    confirm: str


@router.post("/demo/reset", dependencies=[Depends(require_admin)])
async def demo_reset_endpoint(body: ResetIn, request: Request, session_factory=Depends(get_session_factory)):
    if body.confirm != "RESET":
        raise HTTPException(422, 'send {"confirm": "RESET"}')
    s = request.app.state.robot_link.status()
    if s["link"] == "connected" and s["state"] != "ESPERANDO_ORDEN":
        raise HTTPException(409, f"robot is {s['state']}: wait until it is idle at the base")

    def run():
        with session_factory() as db:
            out = demo_reset(db)
            return out, list_tables(db)
    out, tables = await run_in_threadpool(run)
    request.app.state.adapter.recent.clear()
    for feed in (admin_feed, public_feed):
        await feed.broadcast("demo.reset", out)
        await feed.broadcast("tables.updated", {"tables": tables})
    return out
