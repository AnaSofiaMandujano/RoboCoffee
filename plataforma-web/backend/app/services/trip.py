"""Order trip lifecycle (Phase 5.4, refined in 5.5): fills the dashboard columns from robot + adapter events.

| Column (07_datos_dashboard) | Field              | Source (5.5)                                                 |
|-----------------------------|--------------------|--------------------------------------------------------------|
| HoraInicioCarga             | loaded_at          | adapter LOAD_WEIGHT: first stable cup weight at base         |
| HoraListo                   | ready_at           | operator pressed Dispatch (the accepted dispatch)            |
| (internal)                  | dispatched_at      | ORDEN sent and accepted by the robot                         |
| HoraLlegadaMesa             | arrived_at         | EVT LLEGO / TRANSICION a=EN_MESA                             |
| HoraEsperaRetiro            | pickup_pending_at  | adapter: settled at the table, waiting for the customer      |
| HoraEntrega                 | delivered_at       | FIRST of: scale pickup / manual Retirado / robot vaso_retirado|
| HoraRegresoBase             | returned_at        | TRANSICION a=ESPERANDO_ORDEN (or approximated, see below)    |
| PesoCarga_g / PesoEntrega_g | *_weight_g         | adapter LOAD_WEIGHT / DELIVERY_WEIGHT                        |
| Incidencia + cause          | incident(_cause)   | decided ONCE, when the trip ends (incident_for)              |

Every setter is idempotent: the first value wins.
"""
import logging
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AdapterEvent, Order, RobotEvent
from ..order_config import get_order_config
from .orders import record_event

log = logging.getLogger("robocoffee.trip")

NAVIGATION, CUP, NONE = "Navegación", "Vaso", "Ninguna"


def _status(db: Session, order: Order, new: str | None, cause: str, source: str, at: datetime) -> None:
    if new is not None and new != order.status:
        record_event(db, order, new, cause, source, at=at)


def mark_ready(order: Order, at: datetime) -> bool:
    """HoraListo: the operator pressed Dispatch (time of the press that the robot accepted)."""
    if order.ready_at is not None:
        return False
    order.ready_at = at
    return True


def mark_loaded(order: Order, at: datetime | None, grams: float | None) -> bool:
    """HoraInicioCarga + PesoCarga_g: the first stable cup weight at base for the cup this trip carries."""
    changed = False
    if order.loaded_at is None and at is not None:
        order.loaded_at, changed = at, True
    if order.load_weight_g is None and grams is not None:
        order.load_weight_g, changed = grams, True
    return changed


def mark_arrived(db: Session, order: Order, at: datetime) -> bool:
    if order.arrived_at is not None:
        return False
    order.arrived_at = at
    _status(db, order, get_order_config().arrived_status, "robot_at_table", "robot", at)
    return True


def mark_pickup_pending(db: Session, order: Order, at: datetime) -> bool:
    """The robot settled at the table with the cup on: now waiting for the customer."""
    if order.pickup_pending_at is not None:
        return False
    order.pickup_pending_at = at
    if order.delivered_at is None:
        _status(db, order, get_order_config().pickup_pending_status, "waiting_for_customer", "scale", at)
    return True


def set_delivery_weight(order: Order, grams: float) -> bool:
    if order.delivery_weight_g is not None or grams is None:
        return False
    order.delivery_weight_g = grams
    return True


def mark_delivered(db: Session, order: Order, at: datetime, source: str, cause: str) -> bool:
    """source: scale | admin | robot. First one wins."""
    if order.delivered_at is not None:
        return False
    order.delivered_at, order.delivered_source = at, source
    new = get_order_config().delivered_status
    status = new if new is not None else order.status
    record_event(db, order, status, f"delivered:{source}:{cause}", source, at=at)
    return True


def incident_for(db: Session, order: Order) -> tuple[str, str | None]:
    """(incident, cause), decided once when the trip ends. Precedence: Navegación > Vaso > Ninguna.
    How long the robot waits at the table is the robot's own t_entrega (main_real.py --entrega): the
    platform has no waiting timer of its own (removed in 5.5.1).

    Navegación: robot ERROR, DETENIDO by ATASCO, or the trip was cancelled.
    Vaso:       an adapter cup incident during the trip (CUP_LOST_IN_TRANSIT, NO_CUP_AT_DISPATCH,
                NO_CUP_AT_TABLE), OR the robot came back and NOBODY recorded a pickup (no scale pickup,
                no manual Retirado, no vaso_retirado). Since 5.5 this no longer depends on seeing the
                robot's t_entrega event, which can be lost on a WiFi gap.
    Ninguna:    otherwise. DETENIDO by OBSTACULO, ENLACE or PAUSA is not an incident."""
    mid = order.robot_msg_id
    evs = db.scalars(select(RobotEvent).where(RobotEvent.robot_msg_id == mid)).all() if mid else []
    for e in evs:
        f = e.fields or {}
        if e.event_type == "ERROR":
            return NAVIGATION, f"ERROR:{f.get('codigo', '?')}"[:40]
        if e.event_type == "TRANSICION" and f.get("a") == "DETENIDO" and str(f.get("causa", "")).startswith("ATASCO"):
            return NAVIGATION, "ATASCO"
        if e.event_type == "TRANSICION" and f.get("causa") == "cancelada":
            return NAVIGATION, "CANCELADA"
    cup = db.scalar(select(AdapterEvent.cause).where(
        AdapterEvent.robot_msg_id == mid, AdapterEvent.action == "INCIDENT").order_by(AdapterEvent.id).limit(1)) if mid else None
    if cup is not None:
        return CUP, cup
    if order.delivered_at is None:
        timed_out = any(e.event_type == "TRANSICION" and (e.fields or {}).get("a") == "REGRESO_BASE"
                        and (e.fields or {}).get("causa") == "t_entrega" for e in evs)
        return CUP, "ROBOT_TIMEOUT_NO_PICKUP" if timed_out else "NO_PICKUP_RECORDED"
    return NONE, None


def mark_failed(db: Session, order: Order, at: datetime, cause: str) -> bool:
    """6.3: the delivery has definitively failed while the trip is still open (robot ERROR: the robot
    only leaves ERROR with RESET, which drops the order; or the trip was cancelled on the robot).
    Status -> undelivered_status NOW, so admin and customer stop showing "en camino". Nothing changes
    for a cup already delivered or an order already in a no-delivery terminal status. The incident
    (Navegación) is still decided when the trip ends (mark_returned / return reconciliation)."""
    cfg = get_order_config()
    if order.delivered_at is not None or order.status in _no_delivery_terminal(cfg) or not cfg.undelivered_status:
        return False
    log.warning("[FAILED] %s: delivery failed (%s)", order.folio, cause)
    record_event(db, order, cfg.undelivered_status, cause[:80], "robot", at=at)
    return True


def _no_delivery_terminal(cfg) -> set[str]:
    return {s for s in (cfg.pickup_expired_status, "CANCELADA", "RECHAZADA") if s}


def mark_returned(db: Session, order: Order, at: datetime, approx: bool = False) -> bool:
    """approx=True: the return event itself was missed (WiFi gap, backend restart) and the robot was
    later found at base with no order; returned_at is the time that was noticed."""
    if order.returned_at is not None:
        return False
    db.flush()                               # make this event's own row visible to incident_for
    order.returned_at = at
    order.incident, order.incident_cause = incident_for(db, order)
    cause = f"robot_at_base{'_approx' if approx else ''}:{order.incident}"
    cfg = get_order_config()
    new = cfg.returned_status
    if order.delivered_at is None and order.status not in _no_delivery_terminal(cfg):
        new = cfg.undelivered_status or new          # 6.2: trip over, nothing delivered
    if new is not None and new != order.status:
        record_event(db, order, new, cause, "robot", at=at)
    else:
        record_event(db, order, order.status, cause, "robot", at=at)
    return True


RETURN_LOG_TEXT = {"auto_pickup": "automatic pickup confirmation (adapter sent RETIRADO)",
                   "manual": "manual RETIRADO (admin button)",
                   "timeout": "robot t_entrega timeout",
                   "external": "RETIRADO from another client on port 9000"}


def return_cause_for(causa: str, retirado_by: str | None) -> str:
    """6.1: why the robot left the table (EN_MESA -> REGRESO_BASE)."""
    if causa == "t_entrega":
        return "timeout"
    if causa == "vaso_retirado":
        return {"auto": "auto_pickup", "manual": "manual"}.get(retirado_by or "", "external")
    return (causa or "other")[:20]


def apply_robot_event(db: Session, order: Order, name: str, fields: dict, at: datetime,
                      retirado_by: str | None = None) -> bool:
    """One EVT line from the robot, already linked to its order. Returns True if the order changed.
    retirado_by: who the platform sent RETIRADO for this trip ("manual" | "auto"), or None."""
    a, causa = fields.get("a", ""), fields.get("causa", "")
    if name == "LLEGO":
        return mark_arrived(db, order, at)
    if name == "TRANSICION" and a == "EN_MESA":
        return mark_arrived(db, order, at)               # same moment as LLEGO; whichever comes first
    if name == "TRANSICION" and a == "ERROR":
        return mark_failed(db, order, at, f"robot_error:{causa}")
    if name == "ERROR":                                   # EVT ERROR (same moment as the transition)
        return mark_failed(db, order, at, f"robot_error:{fields.get('codigo', '')}")
    if name == "TRANSICION" and a == "REGRESO_BASE" and causa == "cancelada":
        return mark_failed(db, order, at, "cancelled_on_robot")
    if name == "TRANSICION" and a == "REGRESO_BASE" and fields.get("de") == "EN_MESA":
        order.return_cause = return_cause_for(causa, retirado_by)
        log.warning("[RETURN] %s left table %s: %s", order.folio, order.table_number,
                    RETURN_LOG_TEXT.get(order.return_cause, f"robot cause {causa}"))
        expired = get_order_config().pickup_expired_status
        # 6.2: pickup window over -> terminal status NOW (not when the robot reaches the base)
        to = expired if (order.return_cause == "timeout" and order.delivered_at is None and expired) else order.status
        record_event(db, order, to, f"return:{order.return_cause}", "robot", at=at)
        if causa == "vaso_retirado":
            src = "admin" if retirado_by == "manual" else "scale" if retirado_by == "auto" else "robot"
            mark_delivered(db, order, at, src, "vaso_retirado")
        return True
    if name == "TRANSICION" and a == "ESPERANDO_ORDEN":
        return mark_returned(db, order, at)
    return False
