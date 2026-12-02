# RoboCoffee Platform

Order platform for the RoboCoffee OAK9 delivery robot. Architecture and phase plan: [`docs/architecture.md`](docs/architecture.md).

```
robocoffee-platform/
├── docker-compose.yml   # db + backend + frontend
├── .env.example
├── backend/             # FastAPI           (Docker)
├── frontend/            # React + TS + Vite (Docker)
│   (robot subsystem: ../robot/ at the repository root, shared with the Webots model; native Windows)
├── scale_bridge/        # Bluetooth load cell → backend (native Windows, later phase)
└── docs/
```

**Demo day:** follow [`docs/demo-runbook.md`](docs/demo-runbook.md) (startup order, pre-flight checklist,
recovery). Phase notes: [`docs/phase6-presentation-ui.md`](docs/phase6-presentation-ui.md),
[`docs/phase6.1-demo-readiness.md`](docs/phase6.1-demo-readiness.md),
[`docs/phase6.2-refinements.md`](docs/phase6.2-refinements.md),
[`docs/phase6.3-admin-home-consistency.md`](docs/phase6.3-admin-home-consistency.md).

## Run (Windows, Docker Desktop)

```bat
copy .env.example .env
docker compose up --build
```

| URL | What |
|---|---|
| http://localhost:5173 | Main page (Cliente / Administración) |
| http://localhost:5173/order | Customer ordering + live tracking (mobile-first, Spanish) |
| http://localhost:5173/admin | Admin: Centro de control → modules (PIN if `ADMIN_PIN` is set) |
| http://localhost:5173/admin?tab=system | Technical platform status (admin → Sistema) |
| http://localhost:8000/api/health | Backend health JSON (includes the applied schema revision) |
| http://localhost:8000/api/orders | Orders JSON (newest first, `?status=` `&limit=`) |
| http://localhost:8000/api/robot | Robot status (connection, state, order, battery, pose) |
| http://localhost:8000/docs | Interactive API docs |

**Robot:** from `../robot/`, run `python servidor_simulado.py` (or `main_real.py --host <robot ip>`) natively on this PC
before or after `docker compose up`. The backend connects by itself. See
[`docs/robot-integration.md`](docs/robot-integration.md).

Stop: `Ctrl+C`, then `docker compose down`. Add `-v` to also delete the database volume.

Database migrations run automatically on backend start. See [`docs/migrations.md`](docs/migrations.md).
Products, tables and the provisional order statuses are in `backend/app/order_config.json`.

## Tests

```bat
docker compose exec backend pytest -q
```

Tests use a separate `robocoffee_test` database, rebuilt from the migrations on every run.
Your development data is never touched.
