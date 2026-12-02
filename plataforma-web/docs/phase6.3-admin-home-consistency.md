# Phase 6.3: admin home (mockup style) and end-to-end state consistency

Branch `feature/phase-6.3-admin-home-consistency` (from `feature/phase-6.2-refinements`). No migration.

## 1. Admin home
Admin login → **Centro de control** → module → the top navigation stays on every page.

- **Centro de control** is the new home, in the style of the mockup's Admin Control Center. It shows one card per
  module, each with a live badge:

  | Card | Live badge |
  |---|---|
  | **Operación en vivo** (wide) | trips in progress, robot state |
  | **Pedidos** | pending orders |
  | **Mesas** | free tables |
  | **Peso y calidad** | % in tolerance |
  | **Estado del robot** | battery, state |
  | **Finanzas** | revenue today |
  | **Bitácora** | orders today, CSV |
  | **Sesiones** | Robot sheet |

- **Alerts:** a yellow alert list appears only when something needs action: robot disconnected or in ERROR, scale
  silent, an order not delivered or not collected in the last 15 min. Each alert opens the right module.
- **Operación** tab: the operational page (KPIs, current trip, robot/cup cards, next order with Despachar, demo tools)
  moved out of the home into its own tab.
- **Sistema** stays a separate tab (diagnostics), also linked from the home page.

## 2. Robot ERROR lifecycle
**Facts from the robot's `fsm.py`:**
- `ERROR` only exits with `RESET`, which sets `orden_id = None`: the robot never resumes that order.
- `DETENIDO` (obstacle or jam) is temporary, but escalates to ERROR by itself (`E_DETENIDO_TIMEOUT`, or `E_ATASCO`
  after 2 jams).
- A trip cancelled on the robot (`CANCELAR`) returns with `causa=cancelada`.

**So an ERROR during a trip is a definitive delivery failure.** It is now treated as one at the moment it happens:

| Moment | Order status | Customer | Admin |
|---|---|---|---|
| Robot `DETENIDO` | unchanged | "El robot se detuvo un momento. Continuará en breve." | "Robot detenido" toast |
| Robot `ERROR` (or cancelled on the robot), no delivery yet | **`NO_ENTREGADO` immediately** | **"No pudimos completar la entrega"** + go to the counter; kiosk reset | "Robot en ERROR · P-000x queda como No entregado" toast; trip card *Entrega fallida* with recovery steps; home alert |
| Robot back at base after RESET (reconciliation) | stays `NO_ENTREGADO`; incident **Navegación** decided | unchanged | trip closes |
| ERROR **after** the delivery (on the way back) | stays `ENTREGADA` | thank-you screen stays | robot shows ERROR |

**No new status was needed.** The 6.2 terminal statuses already cover it: `NO_ENTREGADO` (delivery failed) and
`NO_RECOGIDO` (pickup window expired). The customer has one dedicated screen for each.

## 3. Consistency rules (admin, customer, robot, order)
One set of rules, used everywhere (`frontend/src/pages/admin/common.tsx`, `frontend/src/orderStage.ts`):

| Concept | Rule | Used by |
|---|---|---|
| Failed order | not delivered and status `NO_ENTREGADO` / `NO_RECOGIDO` | customer outcome, KPIs, home alerts, trip card |
| In progress ("En curso") | dispatched, not delivered, not failed, trip open | home badge, Operación KPI |
| Incident (KPI) | recorded incident **or** failed (before the trip closes) | Operación KPI |
| Trip open (robot still out) | dispatched and not back at base | Pedidos "Activos", Mesas, current-trip card |

Fixed inconsistencies:
- **Robot ERROR:** the order stayed `DESPACHADA` and the customer kept seeing "En camino". Fixed (§2).
- **"En curso" counted failed trips:** it counted every dispatched trip not yet back, including failed ones. Fixed.
- **Incidents KPI was late:** it showed nothing for a failed trip until the robot was back. Fixed.
- **Customer never saw a stopped robot or lost link:** it now shows "Reconectando con el robot…" when the link
  drops, and the DETENIDO note.
- **Trip stepper after a failure:** it showed the live stage. It now shows the milestones that actually happened,
  then *Entrega fallida* / *No recogido*, then *En base*.

## Tests
- **Backend:** 126 tests pass, stable. New tests:
  - ERROR → `NO_ENTREGADO` before anyone moves the robot, then incident Navegación at the base;
  - ERROR after the delivery keeps `ENTREGADA`.
- **Browser E2E** with the real robot state machine in the simulator:
  1. A wheel jam was injected twice → `E_ATASCO`.
  2. The customer saw the failure screen while the robot was still in ERROR, with status `NO_ENTREGADO` and no
     return time.
  3. Admin showed the failure banner and the home alert.
  4. After `RESET` the trip closed as Navegación.
- **Regression:** the 6.1 flow (auto-return 3.1 s, timeout fallback, cancel) and the 6.2 flow (expired pickup,
  calibration, photos, Sistema) still pass, with no page errors.
