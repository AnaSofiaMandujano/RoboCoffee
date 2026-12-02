# Phase 5.5 — Pickup refinement: analysis, changes and validation plan

> **Updated by 5.5.1 (29 Nov):** the 30 s pickup timer (`PICKUP_OVERDUE`, `PICKUP_TIMEOUT`) was **removed**.
> The robot's `t_entrega` is the single source of truth for "nobody took the cup", and the order incident is decided
> once, at trip end. Sections 1–3 below describe 5.5 as first delivered; see §6 for 5.5.1.

29 Nov 2026. Starting point: 5.4 validated (81 tests). Result: 96 tests pass; migration 0005.

## 1. Requests and impact

| # | Request | Impact | Implemented in 5.5 |
|---|---|---|---|
| 1a | **HoraInicioCarga** = first stable cup weight on the scale | New column `orders.loaded_at`, set from adapter `LOAD_WEIGHT` when the trip starts | ✅ |
| 1b | **HoraListo** = operator presses Dispatch | Existing `orders.ready_at` (was always empty) = time the accepted Dispatch request arrived | ✅ |
| 1c | **HoraEntrega** = customer takes the cup | Unchanged (scale / manual / robot, first wins) | ✅ unchanged |
| 1d | Keep Dispatch operator-controlled | No auto-dispatch on placement; Dispatch stays the only way to send `ORDEN` | ✅ unchanged |
| 2 | Arrival ≠ waiting for pickup | FSM: `AT_TABLE` (just arrived) → `PICKUP_PENDING` (waiting) → `PICKUP_CONFIRMING` (cup off) → `PICKUP_CONFIRMED`. Order: `pickup_pending_at` + status `ESPERANDO_RETIRO` | ✅ |
| 3 | 30 s pickup timer → cup incident | `PICKUP_PENDING` ≥ 30 s → `PICKUP_OVERDUE` + `INCIDENT PICKUP_TIMEOUT`; order gets `Vaso` / `PICKUP_TIMEOUT` immediately | ✅ |
| 3b | "Nobody takes it" without `Vaso` | Investigated (§3); incident rule made independent of the robot's timeout event; missed returns reconciled | ✅ |
| 4 | Automatic `RETIRADO` | Recommendation in §4: stays disabled | — (no change) |
| 5 | Validation plan | §5 | plan |

### Consequence to confirm with the dashboard team

With the new meanings, **HoraInicioCarga comes before HoraListo** (cup weighed, then Dispatch). The original
`07_datos_dashboard.md` had the opposite order (HoraListo = barista finished preparing; HoraInicioCarga = cup placed
and sent). Any dashboard formula such as *loading time = HoraInicioCarga − HoraListo* becomes negative. The
platform exports what was asked; the formulas must be reviewed by whoever owns the dashboard.

Also: if the cup is weighed before the order is created, HoraInicioCarga can precede HoraPedido. Without the scale,
HoraInicioCarga and PesoCarga_g stay empty (nothing is invented).

### Timer vs robot wait (decision needed)

NFR-01 sets the robot's wait at the table to **180 s** (`main_real.py --entrega 180`). The new 30 s timer is a
**service** timer: at 30 s the order gets its `Vaso` incident, but the robot keeps waiting until 180 s, and a late
pickup is still detected (HoraEntrega recorded, incident kept). Options:

- keep both (incident at 30 s, robot waits 180 s): current behaviour; or
- align them (`--entrega 30`): the robot returns with the cup at 30 s.

## 2. Changes by layer

| Layer | Change |
|---|---|
| **Database** | Migration **0005** (additive): `orders.loaded_at`, `orders.pickup_pending_at`, `orders.incident_cause` |
| **FSM** (`adapter/fsm.py`) | New states `PICKUP_OVERDUE`, `PICKUP_CONFIRMING`; `PICKUP_PENDING` now = waiting. Timer from the first entry per trip, paused while confirming, kept across Bluetooth gaps, never restarted within a trip, once per trip. Transitions renumbered A1–A20 (`adapter_fsm.md`) |
| **Runner** | Sets `loaded_at` + load weight at trip start, `pickup_pending_at` + `ESPERANDO_RETIRO`, cup incidents immediately |
| **Trip service** | `incident_for` returns (incident, cause); **Vaso whenever the robot returns and no pickup was recorded** (no longer needs the robot's `t_entrega` event) |
| **Robot link** | `ready_at` = Dispatch press; **reconciliation**: an `OK ESTADO` with the robot at base and no order closes recent open trips with an approximate return (`robot_at_base_approx` in `order_events`) |
| **Config** | `ADAPTER_PICKUP_TIMEOUT_S=30`; `order_config.json`: status `ESPERANDO_RETIRO`, `pickup_pending_status` |
| **API** | `GET /api/adapter` adds `pickup_pending_since`, `pickup_timed_out`, `pickup_timeout_s`; orders add `loaded_at`, `pickup_pending_at`, `incident_cause` |
| **Admin** | Steps *Arrived → Waiting for customer → Cup removed → Pickup confirmed*; waiting counter with "incident in N s"; overdue in red; order timeline *Loaded · Dispatch · Arrived · Waiting · Delivered · Back*, incident with cause |
| **CSV** | HoraListo = `ready_at`, HoraInicioCarga = `loaded_at`; extra columns `HoraEsperaRetiro`, `CausaIncidencia` |
| **Replay** | Timer off by default (`--pickup-timeout` to enable); fixed: tick events (staleness, timer) were dropped from replays |

## 3. Investigation: "Nobody takes it" without a `Vaso` incident

In my 5.4 simulator run, trip C (nobody took it) **did** record `Vaso`. In 5.4 a trip got `Vaso` only if the robot's
`TRANSICION a=REGRESO_BASE causa=t_entrega` was stored **and** no pickup was recorded, and the incident was only
computed when `TRANSICION a=ESPERANDO_ORDEN` arrived. Three paths could leave it without `Vaso`:

1. **The return event was missed** (WiFi cut, backend restart, robot software restarted). `returned_at` is never set,
   so the incident stays **empty**. Known limit: the robot link does not replay lost events (`09_pendientes`).
2. **The timeout event was missed** but the return was seen: 5.4 then said `Ninguna`.
3. **A pickup was recorded**: e.g. the cup was lifted from the bench adapter while the robot was `EN_MESA`
   (shadow mode records HoraEntrega from the scale) → `Ninguna` by design.

Diagnostic for the affected order (replace the folio):

```sql
select folio, dispatched_at, arrived_at, delivered_at, delivered_source, returned_at, incident from orders where folio='P-00xx';
select received_at, event_type, fields->>'a' a, fields->>'causa' causa from robot_events
 where robot_msg_id=(select robot_msg_id from orders where folio='P-00xx') and event_type<>'LATIDO' order by id;
```

**5.5 removes all three causes:** the 30 s timer records `Vaso` at the table, independently of robot events;
at return, *no pickup recorded* means `Vaso` whatever the return reason; and a missed return is reconciled from the
next `ESTADO` (robot at base, no order). Case 3 still gives `Ninguna` only if the pickup happened within 30 s.

## 4. Shadow mode: why `RETIRADO` is still not automatic

**There is no technical blocker.** `PICKUP_CONFIRMED` already carries every interlock, and the command path
(`ClienteRobot.retirado()`) is validated on the real robot through the manual button. Switching it on is about 20
lines (a mode `on` that calls `retirado()` once per `PICKUP_CONFIRMED`).

It stays disabled because the **evidence** isn't there yet:

- No real-adapter test of the *false* cases (touch, tap, partial lift, BT drop at the table): only clean pickups.
- The adapter has never ridden on the moving OAK9 (vibration, braking, turns, the 180° turn at the table).
- A false positive makes the robot drive off with a hand at the cup. `09_pendientes` lists the front ultrasonic
  sensors (`FRONTALES`) as still to be configured: **without them there is no obstacle detection.**

**"Nobody takes it" is not the blocker.** In that scenario no pickup is detected, so automatic mode would send
nothing and the robot returns by `t_entrega` as today. That issue was about the **incident data**, now fixed.

**Recommendation:** keep shadow mode until §5 passes, then enable `on` as its own slice (5.6), with `t_entrega`
kept as the fallback and the manual button kept as the override.

## 5. Validation plan (shadow mode, before enabling automatic return)

Record every run: the bridge CSV is kept; `adapter_events` and `scale_readings` are in the database; replay later
with `python -m app.adapter.replay --source COM5 --since "…" --verbose`.

### 5.1 False pickup tests (bench adapter + simulator `--entrega 180`), 10 repetitions each

| # | Action at the table (state PICKUP_PENDING) | Expected | Pass |
|---|---|---|---|
| F1 | Touch the cup / rest a hand on it | no `PICKUP_CONFIRMING` or back to PENDING | 0 confirmations |
| F2 | Lift ~2 cm and put back within 1 s | `PICKUP_CONFIRMING` → `PICKUP_PENDING` | 0 confirmations |
| F3 | Lift and put back after ~1.5 s (worst case) | may confirm: **document** the minimum hold time | measured |
| F4 | Tap / knock the table or adapter hard | no confirmation | 0 |
| F5 | Partial lift (weight 60–140 g) | stays PENDING/CONFIRMING, never confirms | 0 |
| F6 | Turn the adapter off for 5 s, cup still on | `NO_DATA`, then back to PICKUP_PENDING | 0 |
| F7 | Walk the PC out of Bluetooth range | `NO_DATA` / `WINDOW_RESTART` | 0 |
| F8 | Stop the bridge, lift the cup, restart | backlog stored, **not** fed live | 0 |
| F9 | Hot cup for 3 min (thermal drift) | no transitions | 0 |
| F10 | Swap the cup for another of different weight within 1 s | no confirmation | 0 |

### 5.2 Real pickup tests (same setup), 10 each

| # | Action | Expected |
|---|---|---|
| R1 | Normal pickup at 5–20 s | 1 `PICKUP_CONFIRMED`, `Ninguna`, latency ≤ 2.5 s from the physical lift |
| R2 | Quick grab as the robot arrives | confirmed, no `PICKUP_PENDING` row |
| R3 | Pickup late in the robot's wait (e.g. 150 s of `--entrega 180`) | confirmed, `Ninguna`, HoraEntrega recorded |
| R4 | Nobody takes it | robot returns by `t_entrega`; `Vaso` / `ROBOT_TIMEOUT_NO_PICKUP` only then; no HoraEntrega |
| R5 | Manual Retirado before 30 s | `admin` delivery, `Ninguna` |

### 5.3 Real robot trips (adapter mounted on the OAK9, `main_real.py --entrega 180`)

10 trips per table (1, 2, 3 m) with a full cup, all in shadow:

| Check | Pass |
|---|---|
| No `CUP_LOST_IN_TRANSIT` or `PICKUP_CONFIRMING` during transit (vibration, braking) | 0 in 30 trips |
| No false confirmation during the 180° turn / departure | 0 |
| `DELIVERY_WEIGHT` within ±5 g of `LOAD_WEIGHT` (spill) | ≥ 28/30 |
| One `PICKUP_CONFIRMED` per real pickup | 30/30 |
| Latency lift → `PICKUP_CONFIRMED` | p95 ≤ 2.5 s |
| CSV complete for every trip (all columns) | 30/30 |

### 5.4 Edge cases

- Robot link lost at the table (WiFi) while the cup is lifted → `PICKUP_BLOCKED robot_not_at_table`, no confirmation.
- Robot `ERROR` at the table / `PAUSA` → no confirmation; `Navegación` at return.
- Backend restart during a trip → trip reconciled at base (`robot_at_base_approx`), incident decided.
- Two dispatches in a row without returning the cup → second trip `NO_CUP_AT_DISPATCH`.
- Adapter battery dying (`SENSOR_FAULT`/silence) → never a confirmation.
- PC clock change (DST, manual) during a trip → check readings are not "not fed".

### 5.5 Gate to enable automatic `RETIRADO` (5.6)

All of: F1–F10 with **0 false confirmations** · R1–R5 as expected · 30 real trips with 0 false confirmations and
30/30 pickups · front ultrasonic sensors configured and tested · team sign-off. Then `on` mode ships with
`t_entrega` as fallback, the manual button as override, and an "auto RETIRADO sent" record per trip.


## 6. Phase 5.5.1 — Dispatch fix and timeout rollback (29 Nov)

### Dispatch disabled: root cause (reproduced)

`AdminPage.tsx` disables Dispatch when `dispatchBlocker()` returns a reason. It checks: not yet dispatched →
**`catalog.dispatch_from` contains the order status** → robot `link == connected` → robot `free`
(`ClienteRobot.libre`: connected and `ESPERANDO_ORDEN`). The adapter state, weights, `loaded_at` and `ready_at`
are **not** part of it.

The catalog (`GET /api/catalog`) was loaded **once** at page load, with no retry. A page opened or reloaded while the
backend restarted (as when applying 5.5) kept `catalog = null` forever: every Dispatch button was disabled with the
misleading tooltip "status PENDIENTE", while the WebSocket reconnected and the rest of the page looked healthy
(the Status filter showing only *All* was the visible symptom). Reproduced in the browser: same order, robot
`ESPERANDO_ORDEN` → enabled when the page loads with the backend up; disabled when it loads during a restart.

**Fix:** catalog and adapter history reload on every WebSocket (re)connection and retry with backoff until they
succeed; the reason a Dispatch button is disabled is now shown under it ("catalog not loaded (retrying…)",
"robot is EN_MESA", …).

### Timeout rollback

| Removed | Kept |
|---|---|
| `PICKUP_OVERDUE`, `INCIDENT PICKUP_TIMEOUT`, `ADAPTER_PICKUP_TIMEOUT_S`, countdown UI, replay `--pickup-timeout`, writing cup incidents to the order before the trip ends | pickup detection, HoraEntrega from the scale, Arrived → Waiting → Cup removed → Confirmed, `pickup_pending_at`, `ESPERANDO_RETIRO`, `incident_cause`, reconciliation, CSV columns, HoraInicioCarga/HoraListo |

The waiting time is still shown (elapsed only). With `--entrega 180`, a pickup at 150 s gives `Ninguna`; no pickup
gives `Vaso` / `ROBOT_TIMEOUT_NO_PICKUP` when the robot leaves the table. No migration: 0005 columns stay in use.
Automatic `RETIRADO` stays disabled until the adapter mounted on the OAK9 is validated (§5).
