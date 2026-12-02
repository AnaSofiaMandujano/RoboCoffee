"""Settings read from environment variables (.env)."""
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_version: str = "0.6.3-phase6.3"
    database_url: str = "postgresql+psycopg://robocoffee:robocoffee@localhost:5432/robocoffee"

    # Products, tables and provisional order statuses (no migration needed to change them)
    order_config_file: str = str(Path(__file__).with_name("order_config.json"))

    # Robot subsystem: main_real.py (or servidor_simulado.py) listening on TCP
    robot_host: str = "host.docker.internal"
    robot_port: int = 9000
    robot_enabled: bool = True
    # Folder that contains the robot team's robocoffe_cliente.py (mounted read-only from robot/cliente)
    robot_client_dir: str = "/code/robot_cliente"
    # Ask ESTADO every N s while connected, for a live pose (LATIDO has no pose). 0 = off
    robot_poll_s: float = 2.0

    # Scale live view (5.1c): no new reading for this long -> "no_data" (adapter sends every ~0.6 s)
    scale_stale_s: float = 3.0

    # AdapterFSM. Pickup detection (weights, HoraEntrega, incidents) runs in "shadow" and "active".
    #   "active" (6.1): auto-return ON. PICKUP_CONFIRMED -> grace delay -> re-check -> RETIRADO.
    #   "shadow":       auto-return OFF. Nothing is sent; the robot returns by t_entrega or the manual button.
    #   "off":          no cup detection at all (Dispatch is then refused while dispatch_require_cup).
    # Rollback from active = ADAPTER_MODE=shadow + restart backend. The robot's t_entrega stays the fallback.
    adapter_mode: Literal["off", "shadow", "active"] = "shadow"
    # active mode: wait this long after PICKUP_CONFIRMED, then send RETIRADO only if the cup is still absent
    adapter_return_grace_s: float = 1.5
    # Readings older/newer than this (backlog, clock problems) are stored but not fed to the FSM
    adapter_fresh_max_age_s: float = 2.0
    # Phase 6: an order can only be dispatched while the adapter has a VERIFIED cup (state CUP_VERIFIED).
    # false = old behaviour (dispatch without a cup), only for robot tests without the scale.
    dispatch_require_cup: bool = True

    # Exports (Pedidos.csv) use the computer's local time, as the dashboard requires
    export_tz: str = "America/Mexico_City"

    # Phase 6.1: simple shared PIN for admin ACTIONS (dispatch, retirado, cancel, tables, recipes,
    # sessions, demo reset). Empty = no PIN. Not real authentication: a demo safeguard only.
    admin_pin: str = ""


settings = Settings()
