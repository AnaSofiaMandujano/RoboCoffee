# WebSocket protocol: `/api/ws/admin`

Live feed for the admin page. JSON text frames. Through the Vite dev server:
`ws://localhost:5173/api/ws/admin`. Directly on the backend: `ws://localhost:8000/api/ws/admin`.

## Envelope (server → client)

```json
{ "type": "order.created", "ts": "2026-11-17T09:33:35.701+00:00", "data": { … } }
```

`ts` is when the server **sent** the message (UTC). Business timestamps (`created_at`, …) are inside `data`.

## Server → client

| `type` | When | `data` |
|---|---|---|
| `hello` | Right after connecting | `{version, snapshot_limit}` |
| `snapshot` | Right after `hello` | `{orders: Order[]}`: newest 100, same shape as `GET /api/orders` |
| `robot.status` | Right after `snapshot`; then when it changes, at least every 5 s | `RobotStatus`: same as `GET /api/robot` (see `robot-integration.md`) |
| `scale.status` | After `robot.status`; then when `link` changes (`never`/`live`/`no_data`), at least every 5 s | `ScaleStatus`: same as `GET /api/scale` |
| `scale.reading` | After each stored batch from `scale_bridge`: its **newest** reading (≤ 5 per s) | `{grams, raw, received_at, source}` |
| `adapter.event` | Each AdapterFSM transition/action, after it is stored (shadow mode: nothing is sent to the robot) | `adapter_events` row |
| `adapter.status` | Right after `scale.status` on connect (5.3); then after each batch of adapter events | same as `GET /api/adapter` (includes the last 10 events) |
| `order.created` | After a new order is **committed** | `Order` |
| `order.updated` | After an order changes: dispatch accepted, rejected or unanswered (Phase 4) | `Order` |
| `pong` | Reply to `ping` | `{}` |
| `error` | Client sent something unknown | `{detail}` |

`Order` is exactly the `OrderOut` JSON from the REST API.

## Client → server

| `type` | Purpose |
|---|---|
| `ping` | Keep-alive (the admin page sends one every 25 s) |

## Client rules (implemented in `frontend/src/api/ws.ts`)

1. **Merge, don't replace.** Keep a map by `id`. For each order received, keep the one with the newest `updated_at`.
   Duplicates (the same order in `snapshot` and `order.created`) are expected and harmless.
2. **Reconnect** with backoff (1 s, doubling, max 10 s). Every reconnection gets a fresh `snapshot`,
   so updates missed while disconnected are recovered. There's no replay of individual messages.
3. Ignore unknown `type`s, so new message types don't break old pages.
4. While disconnected, treat the robot status as unknown. A fresh `robot.status` comes with every reconnection.

## Server rules

- Broadcast **only after the DB commit**, so an admin never sees an order that isn't stored.
- Connections are kept in memory, in **one backend process**. Several uvicorn workers would each
  see only their own clients, which is fine for a single Windows PC.
- A client that fails or takes > 5 s to receive is dropped. Its page reconnects by itself.
- No authentication yet (same as the robot's TCP port 9000).

## Phase 6: customer feed `/api/ws/public`

Read-only feed for customer pages; it carries no customer names, notes or weights. On connect the server sends
`tables.updated`, `robot.progress` and `adapter.progress`. After that it sends:

| type | data |
|---|---|
| `tables.updated` | `{tables: [...]}`, also sent on the admin feed when the admin toggles a table |
| `order.progress` | order id, folio, product, table, status and trip timestamps (every order create/update) |
| `robot.progress` | `{link, state, robot_order}`, only when it changes |
| `adapter.progress` | `{state}`, only when it changes |

Text pings get a `pong`.
