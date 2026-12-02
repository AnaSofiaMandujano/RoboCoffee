"""6.1: simple shared admin PIN (settings.admin_pin). Not authentication: a demo safeguard so a
customer phone on the same Wi-Fi can't press Dispatch. Empty PIN = disabled."""
import hmac

from fastapi import Header, HTTPException

from ..config import settings


def require_admin(x_admin_pin: str | None = Header(default=None)) -> None:
    if settings.admin_pin and not hmac.compare_digest(x_admin_pin or "", settings.admin_pin):
        raise HTTPException(401, "ADMIN_PIN: wrong or missing admin PIN")
