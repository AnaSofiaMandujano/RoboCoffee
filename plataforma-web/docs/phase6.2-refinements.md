# Phase 6.2: refinements from real use

Branch `feature/phase-6.2-refinements` (from `feature/phase-6.1-demo-readiness`).
Migration **0008** is data only: it corrects the status of old orders. Run `docker compose up -d --build`.

## 1. Admin entry point
- **Old status page:** the engineering page (Backend / Database / Schema / Robot link / Scale / Server time) used to be
  the public `/status` route. It is now the last admin tab, **Sistema**, behind the admin PIN and in Spanish.
- **Old links:** `/status` (bookmarks, old README) redirects to *Admin → Sistema*.
- **Unknown routes** go to the main page.
- **Footer:** the "Estado técnico" link is gone. The admin entry point is the Centro de control.

## 2. "Scale (Bluetooth): not_implemented"
- **Cause:** a placeholder hard-coded in `GET /api/health` in Phase 1 (`{"ingestion": "not_implemented"}`). It was
  never wired to the real scale monitor added in 5.1c. The adapter itself was always working; only that label was
  wrong.
- **Fix:** `/api/health` now reports the real chain HC-05 → scale_bridge → backend from `ScaleMonitor`:
  `scale.link` = `live` | `no_data` | `never`, plus source, age and count. It also reports the adapter
  mode/state/auto-return.
- **Sistema tab shows:**
  - **Conectada · en vivo**;
  - **Sin lecturas recientes** (with the age);
  - **Desconectada** (no readings since the backend started).

## 3. Calibrating C1
- **Cause:** the calibration form is pre-filled with the suggested tolerance, 3σ of the real load weights. C1, the
  coffee used for most tests, had readings of other objects (test weights, a different cup). That made σ huge, so the
  suggestion went past the 200 g limit and the save was refused. The error was hard to read, and a decimal comma
  (`345,5`) was not accepted.
- **Fix: statistics ignore outliers.** Readings more than 40 g from the median are excluded, the same rule for every
  product, and the card shows how many were ignored.
- **Fix: realistic limits.** The suggested tolerance is clamped to [3, 50] g. Limits are now weight 50–1500 g and
  tolerance 0.5–50 g, the same on both sides.
- **Fix: form checks before saving.** The form validates as you type (*Entre 0.5 y 50 g*), accepts `,` or `.`, and
  shows backend errors in Spanish.

## 4–5. Pickup expired: customer UX and order status
**Problem:** when nobody took the cup, the robot left the table by `t_entrega`, but:
- the customer kept seeing "toma tu café" with a running timer until the robot reached the base; and
- the order stayed **`ESPERANDO_RETIRO` forever**, because `returned_status` is `null` = keep the current status.

This was a gap in the status lifecycle, not intended behaviour.

**Solution: two terminal statuses for trips without a delivery.** They are configurable in `order_config.json`.

| Status | When | Set by |
|---|---|---|
| **`NO_RECOGIDO`** (pickup expired) | **The moment** the robot leaves the table with `causa=t_entrega` and no delivery | `EN_MESA → REGRESO_BASE` event |
| **`NO_ENTREGADO`** | Robot back at base without a delivery for any other reason (error, cancelled on the robot, lost link) | `mark_returned` |

- **Unchanged rules:**
  - HoraEntrega stays empty for both statuses.
  - The incident (*Vaso* / *Navegación*) is still decided at the end of the trip.
  - `ENTREGADA` trips are untouched.
- **Customer:** switches **immediately** to *"El tiempo para recoger tu café terminó · El robot regresa a la base con
  tu café · Acércate al mostrador…"*. The timer stops, the robot is shown going back, and the 60 s kiosk reset
  starts.
- **Admin:**
  - a *"nadie tomó el vaso"* toast;
  - the trip stepper shows *No recogido*;
  - the status pill reads *No recogido* / *No entregado*;
  - a *No recogidos* filter in Pedidos.
- **Migration 0008** moves old stuck orders to the right terminal status.

## 6. Other polish
- **Coffee photos** keep a fixed 16:10 frame at every width (phone, iPad, desktop) and fill it (`object-fit: cover`).
  Horizontal photos no longer leave gaps. Verified on an 820 px iPad viewport with 1600×700 images.
- **Main page:** the "order from your phone" address is shown only when the page was opened through the network
  address. On `localhost` it would be wrong for a phone, so it's hidden.
- **Admin trip stepper** uses operator wording (*Esperando retiro*, *En base*). *Duración del viaje* replaces a
  misleading *En camino* timer.
- **Technical cup panel** is translated to Spanish; internal codes remain only in the *Decisiones recientes* list.
- **Header:** the robot/cup chips hide below 1500 px so the tab bar never clips (the Inicio page shows both anyway).
- **Tests:** the auto-return tests poll in-memory events instead of the shared test DB session. This removes a rare
  test-only race.

## Tests
- **Backend:** 124 tests pass, stable across repeated runs. New tests cover:
  - `NO_RECOGIDO` set before the robot is back;
  - `NO_ENTREGADO` after an error;
  - the real scale status in `/health`;
  - outlier-robust recipe statistics and the new limits.
- **Browser E2E** (simulator, active mode, PIN, iPad viewport):
  - photos fill their frames;
  - an uncollected cup → the expired screen while the robot is still `REGRESO_BASE`, status `NO_RECOGIDO`;
  - `/status` → Sistema showing *Conectada · en vivo*;
  - C1 calibration with `351,5` / `4,5`, and 80 rejected client-side.
  - The 6.1 flow still passes (auto-return 3.1 s, timeout fallback, cancel). No page errors.
