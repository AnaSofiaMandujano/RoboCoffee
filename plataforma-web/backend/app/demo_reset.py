"""Demo reset from the command line (same as the admin button), e.g. when the UI is not reachable:

    docker compose exec backend python -m app.demo_reset --yes

Deletes orders, order events and adapter decisions; folios restart at P-0001; tables back to
T1-T3 free / T4 occupied. Keeps robot events, scale readings, robot sessions and recipes.
Restart the backend afterwards (docker compose restart backend) so open pages reload cleanly."""
import sys

from .api.cafe import demo_reset
from .db import SessionLocal

if __name__ == "__main__":
    if "--yes" not in sys.argv:
        sys.exit("This deletes every order. Run again with --yes to confirm.")
    with SessionLocal() as db:
        print(demo_reset(db))
