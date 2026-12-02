"""Runs the AdapterFSM live (Phase 5.2; auto-return added in 6.1).

Feeds the FSM with every stored adapter reading and with the robot state reported by
ClienteRobot, records every transition/action in adapter_events, and pushes them to admin
pages (WebSocket adapter.event / adapter.status).

Modes (settings.adapter_mode):
  shadow  pickup detection active, auto-return OFF: PICKUP_CONFIRMED is recorded, NOTHING is sent.
  active  auto-return ON: PICKUP_CONFIRMED -> wait adapter_return_grace_s -> re-check (cup still absent
          during the whole grace, fresh data, robot still EN_MESA on the same trip) -> RobotLink.retirado(
          by="auto"), the same validated path as the manual button. Outcome recorded as adapter event
          AUTO_RETURN_SENT / AUTO_RETURN_CANCELLED / AUTO_RETURN_FAILED. If nothing is sent, the robot's
          own t_entrega (main_real.py --entrega) still brings it back: that is the fallback.
  off     no cup detection.

Time: readings use the PC reception time (received_at); robot changes and ticks use this backend's
clock. Both are the same Windows PC (bridge-to-DB delay measured at ~5 ms). Readings older or newer
than adapter_fresh_max_age_s (backlog after a backend outage, or a clock problem) are stored by
the ingestion endpoint but NOT fed to the FSM: stale data must never drive a live decision.
"""
import asyncio
import logging
from collections import deque
from collections.abc import Callable
from dataclasses import asdict
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..api.orders import order_json
from ..models import AdapterEvent, Order
from ..realtime.manager import admin_feed, publish_order, publish_public_once
from ..services.trip import mark_delivered, mark_loaded, mark_pickup_pending, set_delivery_weight
from .fsm import CUP_VERIFIED, AdapterConfig, AdapterFSM, Event

log = logging.getLogger("robocoffee.adapter")


class AdapterRunner:
    def __init__(self, mode: str, session_factory: Callable[[], Session], robot_link,
                 cfg: AdapterConfig | None = None, fresh_max_age_s: float = 2.0):
        self.mode = mode                                   # "off" | "shadow"
        self.session_factory = session_factory
        self.robot_link = robot_link
        self.fsm = AdapterFSM(cfg)
        self.fresh_max_age_s = fresh_max_age_s
        self.recent: deque[dict] = deque(maxlen=20)
        self.counters = {"readings_fed": 0, "readings_not_fed": 0, "events": 0,
                         "pickups_confirmed": 0, "pickups_blocked": 0, "incidents": 0}
        self._lock = asyncio.Lock()
        self._last_load_g: float | None = None      # last LOAD_WEIGHT (cup verified at base)...
        self._last_load_at: datetime | None = None  # ...and when it was verified (HoraInicioCarga)
        self._removal_since: dict[int, datetime] = {}   # trip -> first frame < m_off of its window
        self._task: asyncio.Task | None = None
        # 6.1 auto-return: trip -> highest weight seen since PICKUP_CONFIRMED (cup put back -> cancel)
        self._auto_pending: dict[int, float] = {}
        self._auto_done: set[int] = set()            # latch: at most one automatic RETIRADO per trip
        self.grace_s = 1.5

    @property
    def enabled(self) -> bool:
        return self.mode in ("shadow", "active")

    @property
    def auto_return(self) -> bool:
        return self.mode == "active"

    # ------------------------------------------------------------ inputs
    def _robot(self, now: datetime) -> list[Event]:
        s = self.robot_link.status()
        state = s["state"] if s["link"] == "connected" else None      # link down -> unknown
        return self.fsm.on_robot(now.timestamp(), state, s["robot_order"])

    async def on_readings(self, readings) -> None:
        """readings: objects with .received_at (aware datetime) and .grams, already stored."""
        if not self.enabled:
            return
        async with self._lock:
            now = datetime.now(timezone.utc)
            events = self._robot(now)
            for r in sorted(readings, key=lambda x: x.received_at):
                if abs((now - r.received_at).total_seconds()) > self.fresh_max_age_s:
                    self.counters["readings_not_fed"] += 1
                    continue
                self.counters["readings_fed"] += 1
                for trip in self._auto_pending:                       # watch the grace period
                    self._auto_pending[trip] = max(self._auto_pending[trip], r.grams)
                events += self.fsm.on_reading(r.received_at.timestamp(), r.grams)
            await self._emit(events)

    async def _tick(self) -> None:
        while True:
            await asyncio.sleep(1.0)
            try:
                async with self._lock:
                    now = datetime.now(timezone.utc)
                    await self._emit(self._robot(now) + self.fsm.on_tick(now.timestamp()))
            except Exception:
                log.exception("adapter tick failed")

    # ------------------------------------------------------------ outputs
    async def _emit(self, events: list[Event]) -> None:
        if not events:
            return
        rows, changed_orders = await asyncio.to_thread(self._store, events)
        for o in changed_orders:
            await publish_order("order.updated", o)
        for row in rows:
            self.recent.appendleft(row)
            self.counters["events"] += 1
            a = row["action"]
            if a == "PICKUP_CONFIRMED":
                self.counters["pickups_confirmed"] += 1
                trip = row["robot_msg_id"]
                if self.auto_return and trip is not None and trip not in self._auto_done:
                    self._auto_done.add(trip)
                    self._auto_pending[trip] = row["grams"] if row["grams"] is not None else 0.0
                    log.warning("[AUTO-RETURN] pickup confirmed (trip %s): RETIRADO in %.1f s if the cup "
                                "stays off", trip, self.grace_s)
                    asyncio.get_running_loop().create_task(self._auto_return(trip))
                else:
                    log.warning("[SHADOW] pickup confirmed: auto-return OFF, RETIRADO not sent (trip %s); "
                                "the robot returns by t_entrega or the manual button", trip)
            elif a and a.startswith("AUTO_RETURN"):
                self.counters["auto_returns_" + a.split("_")[-1].lower()] = \
                    self.counters.get("auto_returns_" + a.split("_")[-1].lower(), 0) + 1
            elif a == "PICKUP_BLOCKED":
                self.counters["pickups_blocked"] += 1
            elif a == "INCIDENT":
                self.counters["incidents"] += 1
            await admin_feed.broadcast("adapter.event", row)
        await admin_feed.broadcast("adapter.status", self.status())
        await publish_public_once("adapter.progress", {"state": self.fsm.state})

    # ------------------------------------------------------------ 6.1 auto-return
    def _auto_check(self, trip: int, now: float) -> str | None:
        """None = safe to send RETIRADO now; otherwise why not."""
        cfg = self.fsm.cfg
        if self.fsm.state != "PICKUP_CONFIRMED" or self.fsm.trip_order != trip:
            return f"adapter_now_{self.fsm.state}"
        if self.fsm.last_t is None or now - self.fsm.last_t > self.fresh_max_age_s:
            return "no_fresh_reading"
        peak = self._auto_pending.get(trip, 0.0)
        if peak >= cfg.m_off or (self.fsm.last_g is not None and self.fsm.last_g >= cfg.m_off):
            return f"cup_back_{peak:.0f}g"
        s = self.robot_link.status()
        if s["link"] != "connected":
            return "robot_not_connected"
        if s["state"] != "EN_MESA":
            return f"robot_{s['state']}"
        if s["robot_order"] is not None and str(s["robot_order"]) != str(trip):
            return f"robot_on_trip_{s['robot_order']}"
        return None

    async def _auto_return(self, trip: int) -> None:
        try:
            await asyncio.sleep(self.grace_s)
            async with self._lock:
                why = self._auto_check(trip, datetime.now(timezone.utc).timestamp())
                self._auto_pending.pop(trip, None)
                if why is not None:
                    log.warning("[AUTO-RETURN] cancelled (trip %s): %s. Fallback: t_entrega / manual button",
                                trip, why)
                    await self._emit([self._note(trip, "AUTO_RETURN_CANCELLED", why)])
                    return
            try:
                out = await self.robot_link.retirado(by="auto", expect_trip=trip)
                ok, why = out["ok"], out.get("reason") or "ok"
            except Exception as exc:                              # HTTPException from the link, etc.
                ok, why = False, str(getattr(exc, "detail", exc))[:70]
            log.warning("[AUTO-RETURN] RETIRADO %s (trip %s): %s", "sent" if ok else "FAILED", trip, why)
            async with self._lock:
                await self._emit([self._note(trip, "AUTO_RETURN_SENT" if ok else "AUTO_RETURN_FAILED", why)])
        except Exception:
            log.exception("auto-return failed (trip %s)", trip)
        finally:
            self._auto_pending.pop(trip, None)

    def _note(self, trip: int, action: str, cause: str) -> Event:
        return Event(t=datetime.now(timezone.utc).timestamp(), from_state=self.fsm.state, to_state=self.fsm.state,
                     cause=cause, grams=self.fsm.last_g, robot_state=self.fsm.robot_state, robot_order=trip,
                     action=action)

    def _store(self, events: list[Event]) -> tuple[list[dict], list[dict]]:
        with self.session_factory() as db:
            ids = {e.robot_order for e in events if e.robot_order is not None}
            orders = {o.robot_msg_id: o for o in
                      db.query(Order).filter(Order.robot_msg_id.in_(ids)).with_for_update().all()} if ids else {}
            rows = [AdapterEvent(at=datetime.fromtimestamp(e.t, timezone.utc), mode=self.mode,
                                 from_state=e.from_state, to_state=e.to_state, cause=e.cause[:80],
                                 action=e.action, value=e.value, grams=e.grams, robot_state=e.robot_state,
                                 robot_msg_id=e.robot_order,
                                 order_id=orders[e.robot_order].id if e.robot_order in orders else None)
                    for e in events]
            db.add_all(rows)
            changed = {}
            for e, row in zip(events, rows):
                if self._apply_to_order(db, e, row.at, orders.get(e.robot_order)):
                    changed[row.order_id] = orders[e.robot_order]
            db.commit()
            return [self.row_json(r) for r in rows], [order_json(o) for o in changed.values()]

    def _apply_to_order(self, db: Session, e: Event, at: datetime, order: Order | None) -> bool:
        """Phase 5.4: adapter measurements on the order (weights, and HoraEntrega from the scale).
        A measurement, not a command: it applies in shadow mode too; nothing is sent to the robot."""
        if e.action == "LOAD_WEIGHT":
            self._last_load_g, self._last_load_at = e.value, at
        elif not e.action and e.to_state == "EMPTY":
            self._last_load_g = self._last_load_at = None   # that cup is gone
        if not e.action and e.to_state == "PICKUP_CONFIRMING" and e.robot_order is not None:
            self._removal_since[e.robot_order] = at       # first frame below m_off of this window
        if order is None:
            return False
        if not e.action and e.to_state == "IN_TRANSIT" and e.from_state in ("CUP_VERIFIED", "CUP_DETECTED"):
            return mark_loaded(order, self._last_load_at, self._last_load_g)        # HoraInicioCarga
        if not e.action and e.to_state == "PICKUP_PENDING":
            return mark_pickup_pending(db, order, at)                              # waiting for customer
        # Cup INCIDENT events are NOT written to the order here (5.5.1): the order's Incidencia is decided
        # once, when the trip ends (services/trip.incident_for), which reads them from adapter_events.
        if e.action == "DELIVERY_WEIGHT":
            return set_delivery_weight(order, e.value)
        if e.action == "PICKUP_CONFIRMED":
            since = self._removal_since.pop(e.robot_order, at)
            return mark_delivered(db, order, since, "scale", f"{self.mode}_pickup")
        return False

    @staticmethod
    def row_json(r: AdapterEvent) -> dict:
        return {"id": r.id, "at": r.at.isoformat(), "mode": r.mode, "from_state": r.from_state,
                "to_state": r.to_state, "cause": r.cause, "action": r.action, "value": r.value,
                "grams": r.grams, "robot_state": r.robot_state, "robot_msg_id": r.robot_msg_id,
                "order_id": r.order_id}

    def dispatch_blocker(self) -> str | None:
        """Phase 6: Dispatch is allowed only with a VERIFIED cup on the adapter (stable >= m_on).
        EMPTY, CUP_DETECTED (not stable yet), NO_DATA, SENSOR_FAULT, trip states... all block."""
        from ..config import settings
        if not settings.dispatch_require_cup:
            return None
        if not self.enabled:
            return "NO_CUP: cup detection is off (ADAPTER_MODE=off), dispatch needs a verified cup"
        if self.fsm.state != CUP_VERIFIED:
            return f"NO_CUP: no verified cup on the adapter (state {self.fsm.state})"
        return None

    def status(self) -> dict:
        from ..config import settings
        return {"mode": self.mode, "auto_return": self.auto_return, "return_grace_s": self.grace_s, **self.fsm.snapshot(), "counters": dict(self.counters),
                "dispatch_requires_cup": settings.dispatch_require_cup, "dispatch_blocker": self.dispatch_blocker(),
                "config": asdict(self.fsm.cfg), "fresh_max_age_s": self.fresh_max_age_s,
                "recent_events": list(self.recent)[:10]}

    # ------------------------------------------------------------ lifecycle
    def start(self) -> None:
        if self.enabled:
            self._task = asyncio.create_task(self._tick(), name="adapter-tick")

    async def stop(self) -> None:
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
