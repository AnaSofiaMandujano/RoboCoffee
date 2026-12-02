# Phase 6: Dispatch needs a verified cup, auto-return diagnosis, presentation UI

Branch `feature/phase-6-presentation-ui` (from `feature/phase-5.5.1-dispatch-fix-timeout-rollback`).
Migration **0006** (new tables only): after pulling, run `docker compose restart backend`.

## 1. Dispatch only with a verified cup

| Adapter state | Dispatch |
|---|---|
| `CUP_VERIFIED` (stable weight ≥ m_on for ≥ 3 frames / 1.1 s) | allowed |
| `NO_DATA`, `SENSOR_FAULT`, `EMPTY`, `CUP_DETECTED` (still settling), any trip state | **refused** |
| `ADAPTER_MODE=off` | **refused** (no cup detection = no verified cup) |

- **Backend (authoritative).** `RobotLink.dispatch()` calls `AdapterRunner.dispatch_blocker()` *inside the dispatch
  lock*, after the robot-connected check and before anything is sent. If it refuses:
  - The response is HTTP **409** with `detail = "NO_CUP: no verified cup on the adapter (state X)"`.
  - **Nothing is sent to the robot.** No `robot_msg_id` is reserved and no `HoraListo` (`ready_at`) is written.
- **Frontend.** The Dispatch button is disabled and shows the reason, e.g. "no verified cup on the adapter: no cup on
  the adapter". `GET /api/adapter` now includes `dispatch_requires_cup` and `dispatch_blocker`.
- **Setting.** `DISPATCH_REQUIRE_CUP=true` is the default. Set it to `false` only for robot-protocol tests without the
  scale.
- **Tests.**
  - The six blocked states → 409, no `ORDEN` sent, and the order is untouched.
  - `CUP_VERIFIED` → 200.
  - The adapter status reports the blocker.

## 2. "The robot returns after PICKUP_CONFIRMED": diagnosis

The platform **cannot** send `RETIRADO` automatically. There is exactly one sender:
`POST /api/robot/retirado` ← the "Cup taken: send RETIRADO" button, behind a confirm dialog.
`adapter/runner.py` only logs `[SHADOW] pickup confirmed: RETIRADO would be sent now`.
The E2E run confirms this: at `PICKUP_CONFIRMED` the robot was still `EN_MESA`, and it left later with
`causa=t_entrega`.

What makes the robot return, most likely first:

1. **`t_entrega` timeout.** `main_real.py` run **without `--entrega`** uses the default `t_entrega = 10 s`
   (`robocoffe_fsm/config.py`). The robot then leaves about 10 s after arriving, which looks exactly like "it returned
   after pickup" in a quick test.
2. **Another TCP client on :9000.** `CanalTCP` accepts up to 4 clients; `consola_ordenes`, `registro_pruebas`, etc. can
   send `RETIRADO`.
3. **The manual button.**

Check which one it was:

```sql
select received_at, fields->>'de' de, fields->>'a' a, fields->>'causa' causa, robot_msg_id
from robot_events where event_type='TRANSICION' and fields->>'a'='REGRESO_BASE' order by id desc limit 10;
```

- `causa = t_entrega` → timeout (1). Start the robot with `--entrega 180` (or the value you want).
- `causa = vaso_retirado` → `RETIRADO` was received. Look at the order's `delivered_source` / `order_events`:
  - `admin` = the button (3);
  - `robot` without a button press = another client (2).

The Robot status tab now shows these transitions with their cause.

## 3. Presentation UI

Routes:

- `/` main page: **Customer** and **Admin** only (the Robot role was removed).
- `/order` customer flow.
- `/admin?tab=…` admin.
- `/status` technical status page.

### Customer

1. **Menu.** Coffee cards from `/api/catalog`. Exactly one coffee can be chosen; the others are disabled until
   "✓ Selected" is tapped again.
2. **Table.** Tables come from `cafe_tables` and update live over `/api/ws/public` (`tables.updated`). By default T1–T3
   are free and T4 is occupied; T4 has no robot route.
3. **Payment.** Demo only. Nothing is stored or charged. Confirming creates the order (`POST /api/orders`). The backend
   rejects occupied tables with **409** `TABLE_OCCUPIED`.
4. **Order progress.** Real data only; see `frontend/src/orderStage.ts`:

| Stage | Source |
|---|---|
| Preparing your order | order `PENDIENTE` |
| Ready for dispatch | `ready_at` set, or adapter `CUP_VERIFIED` |
| On its way | `dispatched_at` |
| At your table | `arrived_at` (live timer) |
| Waiting for pickup | `pickup_pending_at` (live timer + friendly message) |
| Coffee collected | `delivered_at` → **thank-you screen** |
| Returning to base | delivered + robot `REGRESO_BASE` on this trip |
| Completed | `returned_at` |

   - If the robot returned without a recorded pickup, the page says so politely ("ask our staff").
   - The current order id is kept in `localStorage`, so a refresh keeps the progress page.

### Admin tabs

- **Live orders.**
  - Readiness strip: robot / cup on adapter / weight / Dispatch ready.
  - Dispatch is gated as described in §1.
  - The manual RETIRADO button appears while the robot is `EN_MESA`.
- **Tables.** Toggle occupancy. The change is pushed at once to customers.
- **Weight & Quality.** Replaces the separate recipes page:
  - Recipes: reference weight ± tolerance and valid range (from `order_config.json`; the reference values come from
    the mockup and should be replaced with measured averages).
  - Real load weights per coffee: average, in-tolerance count, last 20 plotted against the band.
- **Robot status.**
  - Robot connection, Bluetooth (scale bridge link), battery (V, with a sparkline since the page opened), state,
    current order, coordinates.
  - Live weight graph with **every** cup state-machine transition marked.
  - The cup state machine panel.
  - Robot FSM transitions (`GET /api/robot/transitions`).
- **Finance.** Real orders × menu prices (demo payment): today, daily average, average order value, revenue by hour,
  per coffee, recent transactions.
- **Order log.** The real order table with the Pedidos.csv columns, search, incident filter, KPIs and CSV export.
- **Robot sessions.** The Robot sheet:
  - Stored in `robot_sessions`.
  - "Suggest" fills InicioTurno (first `ESPERANDO_ORDEN`) and MinParoFalla (time in `ERROR` / `DETENIDO`, except
    `PAUSA`/`OBSTACULO`) from `robot_events`.
  - `GET /api/export/robot.csv` exports the sheet.

No CDNs (works offline); responsive down to phones.

## New API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/tables` | `number, name, seats, occupied, deliverable, available, distance_m` |
| PUT | `/api/tables/{n}` | `{occupied}`; broadcasts `tables.updated` (admin + public) |
| GET | `/api/orders/{id}/progress` | Customer view of one order (no name/notes) |
| WS | `/api/ws/public` | `tables.updated`, `order.progress`, `robot.progress`, `adapter.progress` (state names only) |
| GET | `/api/robot/transitions?minutes=&limit=` | Robot `TRANSICION` events, newest first |
| GET/POST/DELETE | `/api/sessions` | Robot sheet rows |
| GET | `/api/sessions/suggest?day=YYYY-MM-DD` | Suggested shift start + failure downtime |
| GET | `/api/export/robot.csv` | Robot.csv (local time, UTF-8 BOM) |

`/api/catalog` products gain these fields, all presentation only: `price`, `description`, `ingredients`, `tag`,
`nominal_weight_g`, `tolerance_g`. The catalog also gains `currency`.

## Unchanged

- Robot code, firmware, ESP32 and `ClienteRobot` (still the single TCP client).
- The robot FSM.
- Shadow mode: no automatic `RETIRADO`.
- `--entrega` is still the only "nobody took the cup" timeout.
- Dispatch is still pressed by the operator.
