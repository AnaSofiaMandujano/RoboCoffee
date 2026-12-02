# Trip lifecycle and dashboard export (Phases 5.4–5.5.1)

`backend/app/services/trip.py` fills the dashboard columns (`07_datos_dashboard.md`) from robot and adapter
events. Every value is set once: the first source wins and later duplicates change nothing.

| Dashboard column | Order field | Source |
|---|---|---|
| HoraPedido | `created_at` | order created |
| **HoraInicioCarga** | `loaded_at` | **5.5:** adapter `LOAD_WEIGHT`: first stable cup weight at base, for the cup that leaves on the trip |
| **HoraListo** | `ready_at` | **5.5:** the operator pressed **Dispatch** (the press the robot accepted) |
| *(internal)* | `dispatched_at` | robot accepted `ORDEN` (milliseconds after the press) |
| HoraLlegadaMesa *(extra)* | `arrived_at` | `EVT LLEGO` / `TRANSICION a=EN_MESA` |
| HoraEsperaRetiro *(extra, 5.5)* | `pickup_pending_at` | adapter `PICKUP_PENDING`: settled at the table, waiting for the customer |
| HoraEntrega | `delivered_at` + `delivered_source` | first of: **scale** (first frame < 50 g of the confirmed removal) · **admin** (Retirado button) · **robot** (`vaso_retirado`) |
| HoraRegresoBase | `returned_at` | `TRANSICION a=ESPERANDO_ORDEN`; **5.5:** approximated from `ESTADO` if that event was missed |
| PesoCarga_g / PesoEntrega_g | `load_weight_g` / `delivery_weight_g` | adapter `LOAD_WEIGHT` / `DELIVERY_WEIGHT` |
| Incidencia + CausaIncidencia *(extra, 5.5)* | `incident` / `incident_cause` | decided **once, when the trip ends** (5.5.1) |

**Order of the times changed in 5.5.** The cup is weighed before the operator presses Dispatch, so
`HoraInicioCarga < HoraListo`. The original 07 definitions had the opposite order (HoraListo = "barista
finished", HoraInicioCarga = "cup placed and sent"). Any dashboard formula that subtracts these columns must be
reviewed. If the cup is weighed before the order exists, `HoraInicioCarga` can even precede `HoraPedido`.
Without the scale, `HoraInicioCarga` and `PesoCarga_g` stay empty; nothing is invented.

## Incident rules (5.5.1)

The incident is decided **once, when the trip ends** (robot back at base, or reconciled). Nothing is written to
the order's `Incidencia` while the robot is still waiting. **The robot's own `t_entrega`
(`main_real.py --entrega`) is the single source of truth for "nobody took the cup".**

Precedence: **Navegación > Vaso > Ninguna**.

| Value | Cause (`incident_cause`) | When |
|---|---|---|
| `Navegación` | `ERROR:<code>`, `ATASCO`, `CANCELADA` | robot `ERROR`, `DETENIDO` by `ATASCO`, or cancelled |
| `Vaso` | `CUP_LOST_IN_TRANSIT`, `NO_CUP_AT_DISPATCH`, `NO_CUP_AT_TABLE` | the adapter saw a cup problem during the trip |
| `Vaso` | `ROBOT_TIMEOUT_NO_PICKUP` | the robot left the table by `t_entrega` and no pickup was recorded |
| `Vaso` | `NO_PICKUP_RECORDED` | the robot came back, no pickup recorded, return reason not seen (event missed) |
| `Ninguna` | — | a pickup was recorded (scale, manual Retirado or robot) **at any time while the robot waited** |

`DETENIDO` by `OBSTACULO`, `ENLACE` or `PAUSA` is not an incident.

## Order statuses (configurable, still provisional)

`order_config.json`: `arrived_status` (`EN_MESA`), `pickup_pending_status` (`ESPERANDO_RETIRO`, 5.5), `delivered_status` (`ENTREGADA`), `returned_status`
(`null` = keep). Rename or set to `null` without a migration.

## Manual Retirado

`POST /api/robot/retirado` → `ClienteRobot.retirado()` → `RETIRADO id=<n>`, the validated path.
The admin page shows the button only while the robot is `EN_MESA` and asks for confirmation. The backend refuses
(409) unless the robot is `EN_MESA`, and the robot checks again. This is the **only** command in Phase 5 that is
sent to the robot; the adapter state machine is still in shadow mode.

## Export

`GET /api/export/pedidos.csv` (button *Download Pedidos.csv* on `/admin`): UTF-8 with BOM, times
`YYYY-MM-DD HH:MM:SS` in the computer's local time (`EXPORT_TZ`, default `America/Mexico_City`), dot decimals.
Columns in the order of `07_datos_dashboard.md`, then extra columns at the end: `HoraLlegadaMesa`, `FuenteEntrega`, `HoraEsperaRetiro`, `CausaIncidencia`.
`?dispatched_only=false` includes orders never sent to the robot.
**Check the column order against `COL_PEDIDOS` in `registro_pruebas.py`**, which I don't have.
