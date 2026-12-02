"""WebSocket connections and broadcasting (protocol: docs/websocket.md).

In memory, one backend process: fine for a single Windows PC. With several
uvicorn workers each would only see its own clients.
"""
import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket

log = logging.getLogger("robocoffee.realtime")

SEND_TIMEOUT_S = 5.0   # a frozen browser tab must not block broadcasts to the others


def envelope(msg_type: str, data: Any) -> dict:
    """Every server->client message: {type, ts (UTC, ISO 8601), data}."""
    return {"type": msg_type, "ts": datetime.now(timezone.utc).isoformat(), "data": data}


class ConnectionManager:
    def __init__(self) -> None:
        self._clients: set[WebSocket] = set()

    @property
    def count(self) -> int:
        return len(self._clients)

    def add(self, ws: WebSocket) -> None:
        self._clients.add(ws)

    def remove(self, ws: WebSocket) -> None:
        self._clients.discard(ws)

    async def send(self, ws: WebSocket, msg_type: str, data: Any) -> None:
        await ws.send_json(envelope(msg_type, data))

    async def broadcast(self, msg_type: str, data: Any) -> None:
        """Send to every connected client; drop the ones that fail."""
        msg = envelope(msg_type, data)
        for ws in list(self._clients):
            try:
                await asyncio.wait_for(ws.send_json(msg), SEND_TIMEOUT_S)
            except Exception as ex:
                log.info("dropping websocket client: %r", ex)
                self.remove(ws)


# Admin feed: orders. Phase 4 adds robot messages to the same channel.
admin_feed = ConnectionManager()
# Customer pages (Phase 6): only what a customer needs: table occupancy, its order's progress,
# and the robot/adapter STATE names (no weights, names or notes of other customers).
public_feed = ConnectionManager()

PUBLIC_ORDER_FIELDS = ("id", "folio", "product_code", "table_number", "status", "created_at", "ready_at",
                       "loaded_at", "dispatched_at", "arrived_at", "pickup_pending_at", "delivered_at",
                       "delivered_source", "returned_at", "incident", "robot_msg_id", "return_cause", "distance_m")


def public_order(order_json: dict) -> dict:
    return {k: order_json.get(k) for k in PUBLIC_ORDER_FIELDS}


async def publish_order(msg_type: str, order_json: dict) -> None:
    """order.created / order.updated. Call AFTER the DB commit, with OrderOut JSON."""
    await admin_feed.broadcast(msg_type, order_json)
    await public_feed.broadcast("order.progress", public_order(order_json))


_last_public: dict[str, object] = {}


async def publish_public_once(msg_type: str, data: dict) -> None:
    """Broadcast to customers only when the value changed (robot/adapter state names)."""
    if _last_public.get(msg_type) != data:
        _last_public[msg_type] = data
        await public_feed.broadcast(msg_type, data)
