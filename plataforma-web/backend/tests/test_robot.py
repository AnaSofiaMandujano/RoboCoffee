"""Phase 4: dispatch and robot events through the robot team's real ClienteRobot,
against a scripted fake robot (tests/fake_robot.py). Skipped if robocoffe_cliente.py
isn't available (it's mounted from robot/cliente in Docker)."""
import csv
import io
import os
import re
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select, text

from app.config import settings
from app.models import Order, OrderEvent, RobotEvent
from app.robot.link import load_cliente_robot

from .fake_robot import FakeRobot

CLIENT_DIR = os.environ.get("ROBOT_CLIENT_DIR", settings.robot_client_dir)
pytestmark = pytest.mark.skipif(load_cliente_robot(CLIENT_DIR) is None,
                                reason=f"robocoffe_cliente.py not found in {CLIENT_DIR}")


def _wait(cond, timeout=3.0, msg="condition"):
    end = time.time() + timeout
    while time.time() < end:
        if v := cond():
            return v
        time.sleep(0.02)
    raise AssertionError(f"timed out waiting for {msg}")


@pytest.fixture
def robot(migrated_database):
    """(TestClient, FakeRobot, Session factory) with a live ClienteRobot connected to the fake."""
    from fastapi.testclient import TestClient

    from app.db import SessionLocal, engine
    from app.main import app

    with engine.begin() as conn:     # these tests commit for real (several sessions/threads)
        conn.execute(text("TRUNCATE orders, order_events, robot_events, scale_readings RESTART IDENTITY CASCADE"))
    fake = FakeRobot().start()
    saved = settings.model_dump()
    settings.robot_enabled, settings.robot_host, settings.robot_port = True, "127.0.0.1", fake.port
    settings.robot_client_dir, settings.robot_poll_s = CLIENT_DIR, 0
    settings.dispatch_require_cup = False      # robot-protocol tests run without the scale
    app.dependency_overrides.clear()
    try:
        with TestClient(app) as c:
            link = app.state.robot_link
            _wait(lambda: link.status()["state"] == "ESPERANDO_ORDEN", 5, "robot connected")
            link.client.espera_respuesta = 0.3        # faster "no answer" cases
            yield c, fake, SessionLocal
    finally:
        for k, v in saved.items():
            setattr(settings, k, v)
        fake.stop()
        with engine.begin() as conn:
            conn.execute(text("TRUNCATE orders, order_events, robot_events, scale_readings RESTART IDENTITY CASCADE"))


def _new_order(c, table=2):
    r = c.post("/api/orders", json={"product_code": "C1", "table_number": table})
    assert r.status_code == 201
    return r.json()


def _events(S, order_id):
    with S() as db:
        return [(e.from_status, e.to_status, e.cause, e.source) for e in
                db.scalars(select(OrderEvent).where(OrderEvent.order_id == order_id).order_by(OrderEvent.id))]


# ---------------------------------------------------------------- status
def test_robot_status_exposed(robot):
    c, fake, _ = robot
    fake.emit("EVT LATIDO t=5.00 estado=ESPERANDO_ORDEN bat=7.84")
    # battery_v comes straight from ClienteRobot; last_message_at is set by the backend's event
    # consumer, which may still be writing earlier rows: wait for both
    s = _wait(lambda: (s := c.get("/api/robot").json())["battery_v"] == 7.84 and s["last_message_at"] and s,
              msg="battery and last_message_at")
    assert s["link"] == "connected" and s["state"] == "ESPERANDO_ORDEN" and s["free"] is True
    assert s["pose"] == {"x": 0.0, "y": 0.0, "th": 0.0}
    assert s["robot_order"] is None and s["last_message_at"].endswith("+00:00")
    assert c.get("/api/health").json()["robot"]["link"] == "connected"


# ---------------------------------------------------------------- dispatch
def test_dispatch_accepted_sends_orden_and_persists(robot):
    c, fake, S = robot
    o = _new_order(c, table=2)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 200, r.text
    body = r.json()
    mid = body["robot_msg_id"]
    assert body["ok"] and body["robot_state"] == "RECORRIDO_MESA_2"
    assert f"ORDEN id={mid} destino=MESA2" in fake.received          # ClienteRobot.ordenar() format

    order = body["order"]
    assert order["robot_msg_id"] == mid and order["dispatched_at"] is not None
    assert order["status"] == "DESPACHADA"
    assert _events(S, o["id"])[-1][:2] == ("PENDIENTE", "DESPACHADA")

    # the robot's TRANSICION is stored and linked to the order
    ev = _wait(lambda: _robot_event(S, "TRANSICION", mid), msg="TRANSICION stored")
    assert ev.order_id == o["id"] and ev.fields["a"] == "RECORRIDO_MESA_2" and ev.robot_t == 10.0
    assert c.get("/api/robot").json()["robot_order"] == mid


def _robot_event(S, kind, mid):
    with S() as db:
        return db.scalar(select(RobotEvent).where(RobotEvent.event_type == kind, RobotEvent.robot_msg_id == mid))


def test_dispatch_rejected_by_robot_keeps_order_pending(robot):
    c, fake, S = robot
    fake.mode, fake.reject_reason = "reject", "FUERA_DE_BASE"
    o = _new_order(c)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 409 and r.json()["reason"] == "FUERA_DE_BASE"
    order = r.json()["order"]
    assert order["status"] == "PENDIENTE" and order["robot_msg_id"] is None and order["dispatched_at"] is None
    assert _events(S, o["id"])[-1] == ("PENDIENTE", "PENDIENTE", "dispatch_rejected:FUERA_DE_BASE", "admin")


def test_lost_reply_is_confirmed_by_the_robot(robot):
    c, fake, _ = robot
    fake.mode = "reply_lost"                       # robot starts the trip, OK never arrives
    o = _new_order(c, table=3)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 200, r.text
    assert r.json()["order"]["status"] == "DESPACHADA" and r.json()["order"]["dispatched_at"]
    mid = r.json()["robot_msg_id"]
    assert sum(1 for l in fake.received if l.startswith(f"ORDEN id={mid}")) >= 2   # retried with SAME id


def test_no_answer_returns_504_and_can_be_retried(robot):
    c, fake, S = robot
    fake.mode = "silent"
    o = _new_order(c)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 504 and r.json()["reason"] == "SIN_RESPUESTA"
    first = r.json()["robot_msg_id"]
    assert r.json()["order"]["status"] == "PENDIENTE" and r.json()["order"]["robot_msg_id"] == first

    fake.mode = "accept"
    r2 = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r2.status_code == 200 and r2.json()["robot_msg_id"] > first
    causes = [e[2] for e in _events(S, o["id"])]
    # OK reply and the robot's TRANSICION arrive together; whichever is processed first confirms
    assert "dispatch_no_reply" in causes
    assert causes[-1].startswith("robot_ok") or causes[-1] == "confirmed_by_robot_event"
    assert causes.count("dispatch_no_reply") == 1 and len(causes) == 3     # confirmed exactly once
    assert r2.json()["order"]["dispatched_at"] is not None


def test_cannot_dispatch_twice_or_missing(robot):
    c, _, _ = robot
    o = _new_order(c)
    assert c.post(f"/api/orders/{o['id']}/dispatch").status_code == 200
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 409 and "already dispatched" in r.json()["detail"]
    assert c.post("/api/orders/999999/dispatch").status_code == 404


def test_robot_disconnected_gives_503_and_is_recorded(robot):
    c, fake, S = robot
    o = _new_order(c)
    fake.stop()
    _wait(lambda: c.get("/api/robot").json()["link"] == "disconnected", 5, "disconnect")
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 503 and "not connected" in r.json()["detail"]

    # The CONEXION rows are written asynchronously (background thread) right AFTER the link
    # status changes, so wait for them instead of reading once (slower machines lose that race).
    def kinds():
        with S() as db:
            return [(e.event_type, e.fields) for e in db.scalars(select(RobotEvent).order_by(RobotEvent.id))]

    rows = _wait(lambda: (k := kinds()) and k[-1] == ("CONEXION", {"conectado": False}) and k, 5,
                 "disconnect recorded in robot_events")
    assert ("CONEXION", {"conectado": True}) in rows


# ---------------------------------------------------------------- events + WebSocket
def test_every_evt_is_stored_with_utc_receive_time(robot):
    c, fake, S = robot
    fake.emit("EVT LLEGO t=33.10 mesa=1 orden=-")
    fake.emit("EVT ERROR t=40.00 codigo=E_ATASCO orden=- tramo=1/1")
    ev = _wait(lambda: _robot_event_any(S, "ERROR"), msg="ERROR stored")
    assert ev.fields["codigo"] == "E_ATASCO" and ev.robot_msg_id is None and ev.order_id is None
    assert ev.received_at.utcoffset().total_seconds() == 0
    assert ev.raw == "EVT ERROR t=40.00 codigo=E_ATASCO orden=- tramo=1/1"
    _wait(lambda: c.get("/api/robot").json()["error"] == "E_ATASCO", msg="error in status")


def _robot_event_any(S, kind):
    with S() as db:
        return db.scalar(select(RobotEvent).where(RobotEvent.event_type == kind))


def test_admin_websocket_gets_robot_status_and_order_updates(robot):
    c, _, _ = robot
    o = _new_order(c)
    with c.websocket_connect("/api/ws/admin") as ws:
        types = [ws.receive_json()["type"] for _ in range(5)]
        assert types == ["hello", "snapshot", "robot.status", "scale.status", "adapter.status"]
        assert c.post(f"/api/orders/{o['id']}/dispatch").status_code == 200
        seen = {}
        for _ in range(10):
            m = ws.receive_json()
            seen.setdefault(m["type"], m["data"])
            if "order.updated" in seen and seen.get("robot.status", {}).get("state", "").startswith("RECORRIDO"):
                break
            if m["type"] == "robot.status" and m["data"]["state"].startswith("RECORRIDO"):
                seen["robot.status"] = m["data"]
        assert seen["order.updated"]["status"] == "DESPACHADA"
        assert seen["robot.status"]["state"] == "RECORRIDO_MESA_2"


# ---------------------------------------------------------------- Phase 5.4: trip lifecycle
def _order_row(S, order_id):
    with S() as db:
        return db.get(Order, order_id)


def _dispatched(c, table=2):
    o = _new_order(c, table)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 200, r.text
    return o["id"], r.json()["robot_msg_id"]


def test_trip_with_manual_retirado_fills_every_timestamp(robot):
    c, fake, S = robot
    oid, mid = _dispatched(c)
    fake.arrive()
    o = _wait(lambda: (x := _order_row(S, oid)).arrived_at and x, msg="arrived_at")
    assert o.status == "EN_MESA" and o.arrived_at > o.dispatched_at
    _wait(lambda: c.get("/api/robot").json()["state"] == "EN_MESA", msg="robot EN_MESA")

    r = c.post("/api/robot/retirado")
    assert r.status_code == 200, r.text
    assert r.json()["robot_state"] == "REGRESO_BASE" and r.json()["robot_msg_id"] == mid
    assert f"RETIRADO id=" in " ".join(fake.received)               # the real command was sent
    o = _wait(lambda: (x := _order_row(S, oid)).delivered_at and x, msg="delivered_at")
    assert (o.delivered_source, o.status) == ("admin", "ENTREGADA")
    o = _wait(lambda: (x := _order_row(S, oid)).return_cause and x, msg="return_cause")
    assert o.return_cause == "manual"

    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned_at")
    assert o.incident == "Ninguna"
    assert o.dispatched_at < o.arrived_at <= o.delivered_at <= o.returned_at


def test_manual_retirado_refused_when_robot_not_at_table(robot):
    c, fake, _ = robot
    r = c.post("/api/robot/retirado")
    assert r.status_code == 409 and "not EN_MESA" in r.json()["detail"]
    assert not any(l.startswith("RETIRADO") for l in fake.received)   # nothing sent


def test_timeout_without_pickup_is_a_cup_incident(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=1)
    fake.arrive()
    _wait(lambda: _order_row(S, oid).arrived_at, msg="arrived")
    fake.timeout_at_table()
    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert o.incident == "Vaso" and o.delivered_at is None and o.return_cause == "timeout"
    assert o.status == "NO_RECOGIDO"                     # 6.2: terminal status, not ESPERANDO_RETIRO


def test_robot_error_is_a_navigation_incident(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=3)
    fake.error("E_ATASCO")
    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert o.incident == "Navegación" and o.status == "NO_ENTREGADO"     # 6.2


def test_pedidos_csv_export_matches_dashboard_format(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c)
    fake.arrive()
    _wait(lambda: c.get("/api/robot").json()["state"] == "EN_MESA", msg="EN_MESA")
    assert c.post("/api/robot/retirado").status_code == 200
    fake.home()
    _wait(lambda: _order_row(S, oid).returned_at, msg="returned")

    r = c.get("/api/export/pedidos.csv")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert r.content.startswith("\ufeff".encode())                    # UTF-8 BOM for Excel
    rows = list(csv.reader(io.StringIO(r.content.decode("utf-8-sig"))))
    assert rows[0][:12] == ["Folio", "HoraPedido", "Producto", "Mesa", "Distancia_m", "HoraListo",
                            "HoraInicioCarga", "HoraEntrega", "HoraRegresoBase", "Incidencia",
                            "PesoCarga_g", "PesoEntrega_g"]
    row = dict(zip(rows[0], rows[1]))
    assert row["Mesa"] == "2" and row["Distancia_m"] == "2.0" and row["Incidencia"] == "Ninguna"
    assert re.fullmatch(r"\d{4}-\d\d-\d\d \d\d:\d\d:\d\d", row["HoraEntrega"]) and row["FuenteEntrega"] == "admin"
    assert row["HoraListo"] and row["HoraInicioCarga"] == ""        # 5.5: Dispatch press; no scale here
    assert rows[0][-3:] == ["HoraEsperaRetiro", "CausaIncidencia", "CausaRegreso"]
    o = _order_row(S, oid)
    local = o.delivered_at.astimezone(ZoneInfo("America/Mexico_City")).strftime("%Y-%m-%d %H:%M:%S")
    assert row["HoraEntrega"] == local                                 # computer's local time, not UTC


# ---------------------------------------------------------------- Phase 5.5
def test_hora_listo_is_the_dispatch_press(robot):
    c, fake, S = robot
    o = _new_order(c)
    before = datetime.now(timezone.utc)
    assert c.post(f"/api/orders/{o['id']}/dispatch").status_code == 200
    row = _order_row(S, o["id"])
    assert before <= row.ready_at <= row.dispatched_at          # press, then ORDEN accepted
    assert row.loaded_at is None                                 # no scale in this test


def test_nobody_takes_it_is_vaso_even_if_the_timeout_event_is_lost(robot):
    """5.4 needed the robot's t_entrega event to call it Vaso; a WiFi gap could hide it."""
    c, fake, S = robot
    oid, _ = _dispatched(c, table=1)
    fake.arrive()
    _wait(lambda: _order_row(S, oid).arrived_at, msg="arrived")
    fake.home()                                                  # back at base, no t_entrega line seen
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert (o.incident, o.incident_cause) == ("Vaso", "NO_PICKUP_RECORDED")


def test_timeout_event_gives_specific_cause(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=1)
    fake.arrive()
    _wait(lambda: _order_row(S, oid).arrived_at, msg="arrived")
    fake.timeout_at_table()
    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert (o.incident, o.incident_cause) == ("Vaso", "ROBOT_TIMEOUT_NO_PICKUP")


def test_missed_return_event_is_reconciled_from_estado(robot, monkeypatch):
    import app.robot.link as L
    monkeypatch.setattr(L, "RECONCILE_MIN_AGE", L.timedelta(0))
    c, fake, S = robot
    oid, _ = _dispatched(c, table=2)
    fake.arrive()
    _wait(lambda: _order_row(S, oid).arrived_at, msg="arrived")
    fake.state, fake.order = "ESPERANDO_ORDEN", "-"              # robot came back while we were deaf
    fake.emit("OK ESTADO id=1 estado=ESPERANDO_ORDEN orden=- tramo=- x=0.000 y=0.000 th=0.0 error=-")
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="reconciled")
    assert (o.incident, o.incident_cause) == ("Vaso", "NO_PICKUP_RECORDED")
    with S() as db:
        causes = [e.cause for e in db.scalars(select(OrderEvent).where(OrderEvent.order_id == oid))]
    assert any(cs.startswith("robot_at_base_approx") for cs in causes)


def test_robot_error_cause_is_recorded(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=3)
    fake.error("E_TRAMO_TIMEOUT")
    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert (o.incident, o.incident_cause) == ("Navegación", "ERROR:E_TRAMO_TIMEOUT")



# ---------------------------------------------------------------- Phase 6: dispatch needs a verified cup
@pytest.mark.parametrize("state", ["NO_DATA", "EMPTY", "CUP_DETECTED", "SENSOR_FAULT", "IN_TRANSIT", "CUP_LOST"])
def test_dispatch_refused_without_a_verified_cup(robot, state):
    c, fake, S = robot
    settings.dispatch_require_cup = True
    c.app.state.adapter.fsm.state = state
    o = _new_order(c)
    r = c.post(f"/api/orders/{o['id']}/dispatch")
    assert r.status_code == 409 and r.json()["detail"].startswith("NO_CUP") and state in r.json()["detail"]
    assert not any(l.startswith("ORDEN") for l in fake.received)          # nothing sent to the robot
    row = _order_row(S, o["id"])
    assert row.status == "PENDIENTE" and row.robot_msg_id is None and row.ready_at is None


def test_dispatch_allowed_with_verified_cup(robot):
    c, fake, S = robot
    settings.dispatch_require_cup = True
    c.app.state.adapter.fsm.state = "CUP_VERIFIED"
    o = _new_order(c)
    assert c.post(f"/api/orders/{o['id']}/dispatch").status_code == 200
    assert any(l.startswith("ORDEN") for l in fake.received)


def test_adapter_status_reports_dispatch_blocker(robot):
    c, _, _ = robot
    settings.dispatch_require_cup = True
    c.app.state.adapter.fsm.state = "EMPTY"
    s = c.get("/api/adapter").json()
    assert s["dispatch_requires_cup"] is True and s["dispatch_blocker"].startswith("NO_CUP")



# ---------------------------------------------------------------- 6.2: status the moment the pickup window ends
def test_pickup_expired_status_is_set_when_robot_leaves_the_table(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=1)
    fake.arrive()
    _wait(lambda: _order_row(S, oid).arrived_at, msg="arrived")
    fake.timeout_at_table()                                 # EN_MESA -> REGRESO_BASE causa=t_entrega
    o = _wait(lambda: (x := _order_row(S, oid)).status == "NO_RECOGIDO" and x, msg="NO_RECOGIDO")
    assert o.returned_at is None and o.return_cause == "timeout"      # before the robot is back
    p = c.get(f"/api/orders/{oid}/progress").json()
    assert p["status"] == "NO_RECOGIDO" and p["return_cause"] == "timeout"



# ---------------------------------------------------------------- 6.3: robot ERROR = delivery failed, at once
def test_robot_error_marks_order_failed_immediately(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=2)
    fake.error("E_ATASCO")
    o = _wait(lambda: (x := _order_row(S, oid)).status == "NO_ENTREGADO" and x, msg="NO_ENTREGADO on ERROR")
    assert o.returned_at is None and o.delivered_at is None            # before anyone moves the robot
    assert c.get(f"/api/orders/{oid}/progress").json()["status"] == "NO_ENTREGADO"
    fake.home()
    o = _wait(lambda: (x := _order_row(S, oid)).returned_at and x, msg="returned")
    assert o.status == "NO_ENTREGADO" and o.incident == "Navegación"


def test_error_after_delivery_keeps_entregada(robot):
    c, fake, S = robot
    oid, _ = _dispatched(c, table=1)
    fake.arrive()
    _wait(lambda: c.get("/api/robot").json()["state"] == "EN_MESA", msg="EN_MESA")
    assert c.post("/api/robot/retirado").status_code == 200
    _wait(lambda: _order_row(S, oid).delivered_at, msg="delivered")
    fake.error("E_TRAMO_TIMEOUT")                                      # fails on the way back
    time.sleep(0.5)
    assert _order_row(S, oid).status == "ENTREGADA"                    # the customer has the coffee
