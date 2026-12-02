# RoboCoffee demo runbook

Everything needed on demo day, in order. Keep this page open on a second screen.

## 0. Recommended demo configuration

| Setting | Value | Where | Why |
|---|---|---|---|
| `ADAPTER_MODE` | `active` | `.env` | Auto-return ON: the robot leaves about 3 s after the cup is lifted. |
| `ADAPTER_RETURN_GRACE_S` | `1.5` | `.env` | Pause after the pickup is confirmed, so the customer's hand is clear before the robot moves. |
| `ADMIN_PIN` | e.g. `2468` | `.env` | Customer phones on the same Wi-Fi can't press Despachar. |
| `DISPATCH_REQUIRE_CUP` | `true` (default) | `.env` | No dispatch without a verified cup. |
| `ROBOT_POLL_S` | `1` | `.env` | Smoother live robot position and distance on the customer page (read-only `ESTADO` query). |
| `--entrega` | `90` | `main_real.py` | Fallback: the robot returns after 90 s if nobody takes the cup. **Never omit it**: the default is 10 s. |
| Recipes | Calibrated | Admin → Peso y calidad → Calibrar | Uses the measured average; readings more than 40 g from the median (other objects) are ignored. |
| Windows | Sleep off; Docker Desktop starts with Windows | Windows settings | A sleeping PC drops the robot and the Bluetooth link. |

`.env` changes are applied by **re-creating** the backend: `docker compose up -d backend`.
`docker compose restart` does *not* re-read `.env`.

## 1. Before the audience arrives (about 30 min)

1. **Robot.** Battery charged. Place it on the base guide, facing the route (+x). Routes T1/T2/T3 clear.
2. **Adapter.** Arduino Nano + HX711 powered. The HC-05 is paired with the PC (it appears as **COM5**). The tray is
   **empty**.
3. **Network.** The PC and the customer phones must be on the **same Wi-Fi**. Find the PC's IP with `ipconfig`
   (IPv4 address).
4. **Firewall.** Allow phones to reach the web app. Run once, in an administrator terminal:
   ```bat
   netsh advfirewall firewall add rule name="RoboCoffee 5173" dir=in action=allow protocol=TCP localport=5173
   ```
5. **Coffee photos (optional).** Put `C1.jpg`, `C2.jpg`, `C3.jpg` in `frontend/public/img/`.

## 2. Startup order and commands

Run each step in its own terminal, in this order.

```bat
:: 1) Platform (repo folder). Wait until http://localhost:8000/api/health says "ok".
docker compose up -d --build

:: 2) Robot state machine (robot folder)
python main_real.py --host <robot IP> --entrega 90

:: 3) Bluetooth scale bridge (repo folder)
python scale_bridge\scale_bridge.py --port COM5 --quiet
```

4. **Admin, on the PC:** open `http://localhost:5173/admin` and enter the PIN.
5. **Customers:** open `http://<PC IP>:5173/order` on a phone or tablet. The main page also shows this address.

## 3. Pre-flight checklist (Admin → Inicio, then Operación)

- [ ] Admin opens on **Centro de control** (module cards). No yellow alerts at the top.

- [ ] Top bar shows **"● En vivo"**.
- [ ] Robot card: **Conectado** · **En base, listo**, and the battery voltage is visible.
- [ ] Vaso card: **Báscula en vivo**, weight ≈ 0 g, state **Sin vaso**.
- [ ] Vaso card: **Regreso automático: Activado**.
- [ ] Put a full cup on the tray. The Vaso card shows **Vaso verificado** within 2 s. Remove the cup.
- [ ] A phone opens `/order` and shows the menu.
- [ ] **Mesas:** T1–T3 are free and T4 is occupied (or whatever the scenario needs).
- [ ] **Rehearsal trip** (T1):
  1. Order from the phone.
  2. Place the cup, then press **Despachar**.
  3. When the robot arrives, lift the cup.
  4. Check that the phone shows **"¡Listo, lo tienes!"** and then the thank-you screen.
  5. Check that the robot returns about 3 s after the cup was lifted.
  6. Check that Robot → *¿Por qué regresó el robot?* says **Retiro detectado (automático)**.
- [ ] Operación → *Herramientas de demostración* → **Reiniciar demostración** (type `REINICIAR`). This clears the
  rehearsal orders, and folios restart at P-0001.

## 4. Running the demo

1. **Customer (phone):** choose one coffee, pick a table on the floor map, then pay. Payment is a demo.
2. **Admin (PC):** the order appears with a toast. Place the cup on the tray; when the Vaso card says
   **Vaso verificado**, **Despachar** turns on. Press it.
3. **Customer follows it live:** *En camino*, with the distance to the table, then *Por favor, toma tu café*.
4. **The customer lifts the cup.** The phone shows *¡Listo, lo tienes!*, then the thank-you screen with real times.
   The robot returns to the base on its own.
5. **Show the Admin tabs:** the Centro de control cards, Operación KPIs, *Bitácora* (CSV export), *Peso y calidad*, and *Robot* (live weight graph
   with state markers; *Detalles técnicos* for engineering questions).
6. **After the demo:** export **Pedidos.csv** (Bitácora) and **Robot.csv** (Sesiones) for the dashboard.

The customer page goes back to the menu by itself 60 s after a trip ends (kiosk mode).

## 5. Recovery procedures

| Symptom | What to do |
|---|---|
| **Robot desconectado** (toast or red chip) | Check the `main_real.py` window. If it closed, start it again. The platform reconnects by itself. |
| **Robot en ERROR** | The order is already **No entregado** and the customer already sees *"No pudimos completar la entrega"*. Then:<br>1. Hand the coffee over at the counter.<br>2. Stop `main_real.py` (Ctrl+C), which stops the robot.<br>3. Carry the robot to the base guide.<br>4. Start `main_real.py` again.<br>The trip closes by itself (incident *Navegación*) about 5 s after the robot reports idle at base. Don't send `RESET` by hand with another tool: a wrong message id makes the robot reject the platform's next orders (`ID_REPETIDO`) until `main_real.py` is restarted. |
| **Robot Detenido** (obstacle) | Usually temporary: the customer sees *"El robot se detuvo un momento"*. Clear the path. If it stays stopped, the robot turns it into ERROR by itself (see the row above). |
| **Báscula sin datos** (toast; Vaso card red) | 1. Check that the adapter has power.<br>2. Check the `scale_bridge` window and restart it if needed.<br>3. If COM5 is gone, re-pair the HC-05 (`scale_bridge.py --list` shows the ports).<br>While there is no data, Despachar stays blocked. A robot already at a table returns by its timeout. |
| **Despachar is grey** | The reason is shown next to the button, e.g. *coloca el vaso* or *robot: Regresando a base*. Fix that one thing. |
| **Cup lifted but the robot doesn't leave** | 1. Press **Retiro manual** (Operación or Pedidos).<br>2. Afterwards, check Robot → Detalles técnicos → the *AUTO-RETURN cancelled* reason (e.g. the cup was put back, or no fresh reading).<br>The robot's `--entrega` timeout brings it back anyway. |
| **Robot left with the cup still on it** | That is the timeout fallback (nobody took it). The customer sees *"El tiempo para recoger tu café terminó"* at once. The order becomes **No recogido** (incident *Vaso*). Take the cup off at the base and hand it over at the counter. |
| **Auto-return misbehaves** | Roll back:<br>1. Set `ADAPTER_MODE=shadow` in `.env`.<br>2. Run `docker compose up -d backend`.<br>Pickup detection keeps working; returns happen by timeout or the manual button. |
| **Phone can't open the page** | Check the phone is on the same Wi-Fi, use the PC IP (not `localhost`), and check the firewall rule (§1). |
| **Customer page shows an old order** | Tap **Pedir otro café**, or wait for the 60 s kiosk reset. |
| **Admin page looks stale** | Reload the page (F5). It resynchronises everything on connect. |
| **Backend down** (pages say *Reconectando…*) | Check `docker compose logs --tail 50 backend`, then run `docker compose restart backend`. |
| **Need a reset but the UI isn't available** | Run `docker compose exec backend python -m app.demo_reset --yes`, then `docker compose restart backend`. |
| **Forgot the PIN** | It is `ADMIN_PIN` in `.env`. |
| **Need the technical status** | Admin → **Sistema**: backend, database, robot, scale (Bluetooth), cup detection, server time. |

**Why did the robot come back?** Admin → Robot → *¿Por qué regresó el robot?* shows the reason for each trip. It is
also the `CausaRegreso` column in Pedidos.csv. The robot program's own `transiciones_*.csv` has the same information
in its `causa` column:

| Reason shown | `causa` | Meaning |
|---|---|---|
| *Retiro detectado (automático)* | `vaso_retirado` | The adapter confirmed the pickup and sent RETIRADO. |
| *Botón manual* | `vaso_retirado` | An operator pressed Retiro manual. |
| *Tiempo de espera del robot* | `t_entrega` | The robot's own timeout expired. |
| *RETIRADO de otro programa* | `vaso_retirado` | Another client on port 9000 sent RETIRADO. |

## 6. Shutting down

1. Stop `scale_bridge`, then `main_real.py` (Ctrl+C).
2. Run `docker compose stop`.

The data stays in the database volume. **Do not** run `docker compose down -v`: it deletes the database.
