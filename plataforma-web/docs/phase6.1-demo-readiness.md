# Phase 6.1: auto-return, demo readiness, product polish

Branch `feature/phase-6.1-demo-readiness` (from `feature/phase-6-presentation-ui`).
Migration **0007** is additive only. After pulling, run `docker compose up -d --build backend` (this applies the
migration and the new `.env` settings).

## 1. Auto-return (`ADAPTER_MODE=active`)

```
PICKUP_CONFIRMED (cup off ≥ 3 frames / 1.2 s, all interlocks)
   └─ wait ADAPTER_RETURN_GRACE_S (1.5 s)
        └─ re-check, all must hold:
             • adapter still PICKUP_CONFIRMED on the same trip
             • a fresh reading (≤ 2 s old)
             • EVERY reading during the grace < m_off (50 g)      ← cup put back = cancel
             • robot connected, EN_MESA, on the same trip
        ├─ ok  → RobotLink.retirado(by="auto")  (the same validated path as the manual button)
        │        → adapter event AUTO_RETURN_SENT
        └─ not → adapter event AUTO_RETURN_CANCELLED (reason); nothing sent
   RETIRADO rejected / no answer → AUTO_RETURN_FAILED
```

Safety properties:
- **One RETIRADO per trip at most:** a latch per `robot_msg_id`.
- **Robot-side check stays:** the robot only accepts `RETIRADO` while `EN_MESA`.
- **Fallback is untouched:** the robot's own `t_entrega` (`main_real.py --entrega`) still brings it back if nothing is
  sent.
- **The manual button still works.**

Modes (only the auto-return part differs):

| `ADAPTER_MODE` | Pickup detection (weights, HoraEntrega, incidents) | Auto-return |
|---|---|---|
| `active` | on | **on** |
| `shadow` | on | off: robot returns by `t_entrega` or the manual button (rollback) |
| `off` | off | off (Dispatch refused: no verified cup) |

**Why the robot came back** is now stored per order in `orders.return_cause`. It is set from the robot's
`EN_MESA → REGRESO_BASE` transition:

| `return_cause` | Robot `causa` | Meaning |
|---|---|---|
| `auto_pickup` | `vaso_retirado` | RETIRADO sent by the auto-return |
| `manual` | `vaso_retirado` | RETIRADO sent from the admin button |
| `timeout` | `t_entrega` | The robot's own timeout |
| `external` | `vaso_retirado` | RETIRADO the platform did not send (another client on :9000) |

Where to see it:
- Backend log, e.g. `[RETURN] P-0001 left table 3: automatic pickup confirmation (adapter sent RETIRADO)`.
- Each auto-return decision is also logged with an `[AUTO-RETURN]` prefix.
- Admin → Robot → *¿Por qué regresó el robot?*.
- Order log, *Regreso por* column.
- `CausaRegreso`: a new **last** column in Pedidos.csv.

## 2. Wording

The confusing SHADOW badge is gone. The UI now says:
- **Detección de retiro: activa**, plus one of:
  - **Regreso automático: ACTIVADO** (RETIRADO 1.5 s after confirmation), or
  - **Regreso automático: DESACTIVADO** (the robot returns by its waiting time or the manual button).

## 3. Readable labels and Spanish UI

The whole UI is now in Spanish. Internal codes map to labels in `frontend/src/i18n/labels.ts`:

| Code | Label |
|---|---|
| `ESPERANDO_ORDEN` | En base, listo |
| `RECORRIDO_MESA_n` | Yendo a Mesa n |
| `EN_MESA` | En la mesa |
| `REGRESO_BASE` | Regresando a base |
| `PENDIENTE` | Pendiente |
| `DESPACHADA` | Despachado |
| `ENTREGADA` | Entregado |
| Cup states | Spanish phrases |
| Return causes and incidents | Spanish phrases |

Raw codes remain only as tooltips and in Robot → **Detalles técnicos**.

## 4. Admin

**Inicio (Control Center) is the default admin page:**
- **KPIs for today:** orders, in progress, delivered, incidents, revenue.
- **Current trip card:**
  - stage stepper, table and distance, live robot position on the floor map;
  - dispatch / arrival / delivery times;
  - manual-pickup button when the robot is at the table.
- **Robot card:** state, battery, position, return mode.
- **Cup card:** cup state, weight, scale link, auto-return on/off.
- **Next order card:** **Despachar** / **Cancelar**, with the blocking reason shown.
- **Herramientas de demostración:** demo reset.

Elsewhere:
- **Header status chips:** robot state, cup state, live/reconnecting.
- **Toasts:** new order, dispatch result, arrival, robot error/disconnect, scale lost, and why the robot returned.
- **Icons:** one inline-SVG set (`components/Icon.tsx`) replaces all emoji.
- **Robot tab:** engineering detail is behind **Detalles técnicos**.
- **Default periods:** Finanzas and Bitácora default to **Hoy** (options: 7 días, Todo).
- **Admin PIN:** optional (`ADMIN_PIN`).

## 5. Customer (mobile-first)

- **Navigation:** a step indicator (Menú, Mesa, Pago, Seguimiento) and a sticky bottom action button on phones.
- **Coffee photos:** real photos are used if present in `frontend/public/img/C1.jpg …`; the drawing is the fallback.
- **Table step:** a floor map (Base → T1 1 m → T2 2 m → T3 3 m, T4 off-route).
- **Tracking hero card:**
  - the current stage;
  - the number of orders ahead;
  - **live distance**: "El robot está a 1.2 m de tu mesa", from the robot pose;
  - the robot on the map.
- **"Listo para salir"** now appears only for the next order in line (`ahead = 0`).
- **Pickup:**
  - the main message is **"Por favor, toma tu café del robot"**;
  - the waiting timer appears only after 20 s;
  - the phone vibrates on arrival;
  - **"¡Listo, lo tienes!"** appears the moment the cup is lifted (`PICKUP_CONFIRMING`).
- **Thank-you screen:**
  - coffee, table, order→table time, arrival→pickup time;
  - **kiosk reset to the menu 60 s after the trip ends**.

## 6. Demo tools

- **Cancel** a pending (never dispatched) order: `POST /api/orders/{id}/cancel` → `CANCELADA`.
- **Demo reset:** `POST /api/demo/reset {"confirm":"RESET"}`, from the admin button or
  `python -m app.demo_reset --yes`.
  - **Deletes** orders, order events and adapter decisions; folios restart at P-0001.
  - **Resets tables** to T1–T3 free, T4 occupied.
  - **Keeps** robot events, scale readings, sessions and recipes.
  - **Refused** while the robot is busy. Open pages reload themselves.
- **Runbook:** `docs/demo-runbook.md`.

## 7. Recipe calibration (no dispatch validation)

- **Table:** `recipes` overrides the `order_config.json` defaults.
- **`GET /api/recipes`:** the reference weight and tolerance, plus statistics of the last 30 real load weights per
  coffee, and a suggested tolerance = max(3σ, 3 g).
- **`PUT` / `DELETE /api/recipes/{code}`:** calibrate, or restore the default.
- **UI:** Peso y calidad → **Calibrar**, prefilled with the measured average.
- **Scope:** analysis only. Dispatch is **not** validated against recipes (postponed on purpose).

## New / changed API

| Method | Path | Notes |
|---|---|---|
| POST | `/api/orders/{id}/cancel` | Admin. Only pending, never-dispatched orders. |
| POST | `/api/demo/reset` | Admin. Body `{"confirm":"RESET"}`. |
| GET | `/api/recipes` | Recipes plus measured statistics. |
| PUT/DELETE | `/api/recipes/{code}` | Admin. Calibrate / restore. |
| GET | `/api/admin/check` | 200 when the `X-Admin-Pin` header is valid (or no PIN is configured). |
| GET | `/api/adapter` | Adds `auto_return` and `return_grace_s`. |
| GET | `/api/orders/{id}/progress` | Adds `ahead`, `return_cause`, `distance_m`. |
| WS public | `robot.progress` | Adds `x` (pose, m). |
| WS both | `demo.reset` | Pages reload / start over. |

Admin endpoints need the `X-Admin-Pin` header when `ADMIN_PIN` is set: dispatch, retirado, tables PUT, sessions
POST/DELETE, cancel, recipes PUT/DELETE, demo reset. Customer endpoints never need it.

## Tests

121 backend tests pass. New tests cover:
- **Auto-return:** RETIRADO sent after the grace and only once; cancelled when the cup is put back; cancelled when the
  robot already left; failure recorded; shadow mode never sends.
- **Return cause:** `manual` and `timeout` on the robot path, plus the mapping.
- **Demo tools:** cancel, admin PIN, recipe calibration overriding the catalog, demo reset (folio back to P-0001),
  orders ahead.

Browser E2E against the simulator, with `ADAPTER_MODE=active` and a PIN:
1. Full mobile customer journey.
2. The robot left **3.1 s after the cup was lifted** (`return_cause=auto_pickup`).
3. A second trip with nobody taking the cup → `timeout`, no HoraEntrega.
4. Cancel from the Pedidos tab.
5. No page errors.
