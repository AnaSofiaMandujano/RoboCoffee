"""Phase 6: café tables, customer feed, robot sessions, product display info."""
from datetime import datetime, timedelta, timezone

import pytest

from app.models import RobotEvent


def test_tables_seeded(client):
    t = {x["number"]: x for x in client.get("/api/tables").json()}
    assert [t[n]["available"] for n in (1, 2, 3)] == [True, True, True]
    assert t[4]["occupied"] and not t[4]["deliverable"] and not t[4]["available"]
    assert t[1]["name"] == "Window Corner" and t[2]["distance_m"] == 2


def test_toggle_table_blocks_orders_and_pushes_to_customers(client):
    with client.websocket_connect("/api/ws/public") as ws:
        first = ws.receive_json()
        assert first["type"] == "tables.updated"
        ws.receive_json(); ws.receive_json()                         # robot.progress, adapter.progress
        r = client.put("/api/tables/2", json={"occupied": True})
        assert r.status_code == 200
        msg = ws.receive_json()
        assert msg["type"] == "tables.updated"
        assert next(x for x in msg["data"]["tables"] if x["number"] == 2)["available"] is False
    r = client.post("/api/orders", json={"product_code": "C1", "table_number": 2})
    assert r.status_code == 409 and "TABLE_OCCUPIED" in r.json()["detail"]
    client.put("/api/tables/2", json={"occupied": False})
    assert client.post("/api/orders", json={"product_code": "C1", "table_number": 2}).status_code == 201


def test_public_feed_gets_order_progress_without_private_fields(client):
    with client.websocket_connect("/api/ws/public") as ws:
        for _ in range(3):
            ws.receive_json()
        o = client.post("/api/orders", json={"product_code": "C2", "table_number": 1,
                                             "customer_name": "Ana", "notes": "secret"}).json()
        msg = ws.receive_json()
        assert msg["type"] == "order.progress" and msg["data"]["id"] == o["id"]
        assert "customer_name" not in msg["data"] and "notes" not in msg["data"]
    p = client.get(f"/api/orders/{o['id']}/progress").json()
    assert p["status"] == "PENDIENTE" and "customer_name" not in p
    assert client.get("/api/orders/999999/progress").status_code == 404


def test_catalog_has_display_info(client):
    c = client.get("/api/catalog").json()
    assert c["currency"] == "MXN"
    p = {x["code"]: x for x in c["products"]}
    assert p["C2"]["price"] > 0 and p["C2"]["ingredients"] and p["C1"]["nominal_weight_g"] == 345.0


def test_robot_sessions_crud_suggest_and_csv(client, db):
    day = "2026-11-20"
    base = datetime(2026, 11, 20, 15, 0, tzinfo=timezone.utc)         # 09:00 Mexico City
    for i, (a, causa) in enumerate([("ESPERANDO_ORDEN", None), ("DETENIDO", "PAUSA"), ("ESPERANDO_ORDEN", None),
                                    ("ERROR", None), ("ESPERANDO_ORDEN", None)]):
        db.add(RobotEvent(event_type="TRANSICION", received_at=base + timedelta(minutes=10 * i),
                          fields={"a": a, **({"causa": causa} if causa else {})}, raw="x"))
    db.flush()
    s = client.get(f"/api/sessions/suggest?day={day}").json()
    assert s["shift_start"].startswith("2026-11-20T15:00") and s["downtime_min"] == 10.0   # ERROR only
    r = client.post("/api/sessions", json={"day": day, "shift_start": s["shift_start"], "recharges": 1,
                                           "recharge_min": 20, "downtime_min": s["downtime_min"], "notes": "demo"})
    assert r.status_code == 201
    sid = r.json()["id"]
    assert client.get("/api/sessions").json()[0]["id"] == sid
    csv = client.get("/api/export/robot.csv")
    lines = csv.content.decode("utf-8-sig").splitlines()
    assert lines[0].startswith("Fecha,InicioTurno") and "2026-11-20 09:00:00" in lines[1]
    assert client.delete(f"/api/sessions/{sid}").status_code == 204
    assert client.get("/api/sessions").json() == []


def test_robot_transitions_endpoint(client, db):
    now = datetime.now(timezone.utc)
    db.add(RobotEvent(event_type="TRANSICION", received_at=now - timedelta(seconds=5),
                      fields={"de": "EN_MESA", "a": "REGRESO_BASE", "causa": "t_entrega"}, raw="x"))
    db.add(RobotEvent(event_type="LATIDO", received_at=now, fields={}, raw="y"))
    db.flush()
    r = client.get("/api/robot/transitions?minutes=5").json()
    assert len(r) == 1 and r[0]["to_state"] == "REGRESO_BASE" and r[0]["cause"] == "t_entrega"


# ---------------------------------------------------------------- 6.1
from app.config import settings
from app.services.trip import return_cause_for


def test_return_cause_mapping():
    assert return_cause_for("t_entrega", None) == "timeout"
    assert return_cause_for("vaso_retirado", "auto") == "auto_pickup"
    assert return_cause_for("vaso_retirado", "manual") == "manual"
    assert return_cause_for("vaso_retirado", None) == "external"


def test_cancel_pending_order(client):
    o = client.post("/api/orders", json={"product_code": "C1", "table_number": 1}).json()
    r = client.post(f"/api/orders/{o['id']}/cancel")
    assert r.status_code == 200 and r.json()["status"] == "CANCELADA"
    assert client.post(f"/api/orders/{o['id']}/cancel").status_code == 409     # not twice


def test_admin_pin_guards_actions(client):
    settings.admin_pin = "1234"
    try:
        assert client.put("/api/tables/1", json={"occupied": True}).status_code == 401
        assert client.get("/api/admin/check", headers={"X-Admin-Pin": "0000"}).status_code == 401
        assert client.get("/api/admin/check", headers={"X-Admin-Pin": "1234"}).json()["pin_required"] is True
        assert client.put("/api/tables/1", json={"occupied": False}, headers={"X-Admin-Pin": "1234"}).status_code == 200
        assert client.post("/api/orders", json={"product_code": "C1", "table_number": 1}).status_code == 201  # customers: no PIN
    finally:
        settings.admin_pin = ""


def test_recipes_calibration_overrides_catalog(client, db):
    from app.models import Order
    for g in (352.0, 353.0, 351.5):
        db.add(Order(product_code="C2", table_number=1, distance_m=1, status="ENTREGADA", load_weight_g=g))
    db.flush()
    r = {x["code"]: x for x in client.get("/api/recipes").json()}
    assert r["C2"]["source"] == "default" and r["C2"]["measured"]["n"] == 3
    assert r["C2"]["measured"]["mean"] == pytest.approx(352.2, abs=0.05) and r["C2"]["suggested_tolerance_g"] >= 3.0
    client.put("/api/recipes/C2", json={"nominal_weight_g": 352.2, "tolerance_g": 4.0, "samples": 3})
    cat = {p["code"]: p for p in client.get("/api/catalog").json()["products"]}
    assert cat["C2"]["nominal_weight_g"] == 352.2 and cat["C2"]["tolerance_g"] == 4.0
    client.delete("/api/recipes/C2")
    assert {p["code"]: p for p in client.get("/api/catalog").json()["products"]}["C2"]["nominal_weight_g"] == 380.2


def test_demo_reset(client, db):
    client.post("/api/orders", json={"product_code": "C1", "table_number": 1})
    client.put("/api/tables/2", json={"occupied": True})
    assert client.post("/api/demo/reset", json={"confirm": "nope"}).status_code == 422
    r = client.post("/api/demo/reset", json={"confirm": "RESET"})
    assert r.status_code == 200 and r.json()["orders_deleted"] >= 1
    assert client.get("/api/orders").json() == []
    t = {x["number"]: x for x in client.get("/api/tables").json()}
    assert not t[2]["occupied"] and t[4]["occupied"]
    o = client.post("/api/orders", json={"product_code": "C1", "table_number": 1}).json()
    assert o["folio"] == "P-0001"


def test_progress_reports_orders_ahead(client):
    a = client.post("/api/orders", json={"product_code": "C1", "table_number": 1}).json()
    b = client.post("/api/orders", json={"product_code": "C2", "table_number": 2}).json()
    assert client.get(f"/api/orders/{a['id']}/progress").json()["ahead"] == 0
    assert client.get(f"/api/orders/{b['id']}/progress").json()["ahead"] == 1


# ---------------------------------------------------------------- 6.2
def test_health_reports_real_scale_status(client):
    h = client.get("/api/health").json()
    assert h["scale"]["link"] == "never" and "ingestion" not in h["scale"]
    client.post("/api/scale/readings", json={"source": "COM5", "readings": [
        {"raw": "PESO:0.4", "grams": 0.4, "received_at": datetime.now(timezone.utc).isoformat()}]})
    h = client.get("/api/health").json()
    assert h["scale"]["link"] == "live" and h["scale"]["source"] == "COM5"
    assert h["adapter"]["mode"] in ("shadow", "active", "off")


def test_recipe_stats_ignore_outliers_and_suggest_sane_tolerance(client, db):
    from app.models import Order
    for g in (345.0, 346.0, 344.5, 345.5, 612.0, 160.0):     # two test objects on C1
        db.add(Order(product_code="C1", table_number=1, distance_m=1, status="ENTREGADA", load_weight_g=g))
    db.flush()
    r = {x["code"]: x for x in client.get("/api/recipes").json()}["C1"]
    assert r["measured"]["n"] == 4 and r["measured"]["excluded"] == 2
    assert r["measured"]["mean"] == pytest.approx(345.2, abs=0.1)
    assert 3.0 <= r["suggested_tolerance_g"] <= 50.0
    ok = client.put("/api/recipes/C1", json={"nominal_weight_g": r["measured"]["mean"],
                                              "tolerance_g": r["suggested_tolerance_g"], "samples": 4})
    assert ok.status_code == 200
    assert client.put("/api/recipes/C1", json={"nominal_weight_g": 345, "tolerance_g": 80}).status_code == 422
