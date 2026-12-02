"""GET /api/health — status of every subsystem the platform depends on."""
from datetime import datetime, timezone

from fastapi import APIRouter, Request

from ..config import settings
from ..db import check_db
from ..realtime.manager import admin_feed

router = APIRouter(tags=["health"])


def _scale(request: Request) -> dict:
    s = request.app.state.scale_monitor.status()
    return {"link": s["link"], "source": s["source"], "age_s": s["age_s"],
            "readings_received": s["readings_received"], "stale_after_s": s["stale_after_s"]}


@router.get("/health")
def health(request: Request):
    db = check_db()
    robot = request.app.state.robot_link.status()
    return {
        "status": "ok" if db["status"] == "ok" else "degraded",
        "version": settings.app_version,
        "time_utc": datetime.now(timezone.utc).isoformat(),
        "database": db,
        # ClienteRobot link to main_real.py / servidor_simulado.py (details: GET /api/robot)
        "robot": {
            "host": settings.robot_host,
            "port": settings.robot_port,
            "link": robot["link"] if settings.robot_enabled else "disabled",
            "state": robot["state"],
        },
        # 6.2: real status of the HC-05 -> scale_bridge -> backend chain (was a Phase 1 placeholder).
        # link: live (fresh readings) | no_data (readings stopped) | never (none since backend start)
        "scale": _scale(request),
        "adapter": {"mode": request.app.state.adapter.mode, "state": request.app.state.adapter.fsm.state,
                    "auto_return": request.app.state.adapter.auto_return},
        "realtime": {"admin_clients": admin_feed.count},
    }
