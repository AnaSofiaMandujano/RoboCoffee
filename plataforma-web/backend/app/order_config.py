"""Loads and validates order_config.json (products, tables, provisional statuses).

Business vocabulary lives in that file, not in code or in the database schema, so
renaming a status or re-measuring a table distance never needs a migration.
"""
import json
from functools import lru_cache
from pathlib import Path

from pydantic import BaseModel, model_validator

from .config import settings


class Product(BaseModel):
    code: str
    name: str
    # Phase 6, presentation only (customer menu, finance, quality page). Never used by robot/adapter logic.
    price: float = 0.0
    description: str = ""
    ingredients: list[str] = []
    tag: str = ""
    nominal_weight_g: float | None = None   # cup + drink + lid; None = not calibrated yet
    tolerance_g: float = 10.0               # paper: delta = 10 g


class Table(BaseModel):
    number: int
    robot_destination: str
    distance_m: float


class OrderConfig(BaseModel):
    products: list[Product]
    tables: list[Table]
    currency: str = "MXN"
    statuses: list[str]
    initial_status: str
    dispatch_from: list[str]        # statuses from which an order can be sent to the robot
    dispatched_status: str          # status once the robot accepts ORDEN
    arrived_status: str | None = None     # robot reached the table (EVT LLEGO)
    pickup_pending_status: str | None = None  # settled at the table, waiting for the customer (5.5)
    delivered_status: str | None = None   # customer took the cup (scale / manual Retirado / robot)
    returned_status: str | None = None    # robot back at base
    pickup_expired_status: str | None = None  # 6.2: robot left the table by t_entrega, no pickup
    undelivered_status: str | None = None     # 6.2: back at base without delivery (other reasons)

    @model_validator(mode="after")
    def _check(self):
        if not self.products or not self.tables or not self.statuses:
            raise ValueError("products, tables and statuses must not be empty")
        for name, values in (("product codes", [p.code for p in self.products]),
                             ("table numbers", [t.number for t in self.tables]),
                             ("statuses", self.statuses)):
            if len(values) != len(set(values)):
                raise ValueError(f"duplicate {name}")
        trip = [x for x in (self.arrived_status, self.pickup_pending_status, self.delivered_status,
                            self.returned_status, self.pickup_expired_status, self.undelivered_status)
                if x is not None]
        for name in [self.initial_status, self.dispatched_status, *self.dispatch_from, *trip]:
            if name not in self.statuses:
                raise ValueError(f"status {name!r} (initial/dispatch) is not in statuses")
        return self

    def product(self, code: str) -> Product | None:
        return next((p for p in self.products if p.code == code), None)

    def table(self, number: int) -> Table | None:
        return next((t for t in self.tables if t.number == number), None)


def load_order_config(path: str | Path) -> OrderConfig:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    data = {k: v for k, v in data.items() if not k.startswith("_")}   # drop _comments
    return OrderConfig.model_validate(data)


@lru_cache
def get_order_config() -> OrderConfig:
    return load_order_config(settings.order_config_file)
