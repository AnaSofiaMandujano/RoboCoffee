"""Phase 6.2: data only. Orders whose trip ended WITHOUT a delivery were left forever in their last
in-trip status (usually ESPERANDO_RETIRO). Give them the new terminal statuses:
NO_RECOGIDO (robot left the table by t_entrega) and NO_ENTREGADO (any other undelivered return).

Revision ID: 0008
Revises: 0007
"""
from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None

IN_TRIP = "('DESPACHADA', 'EN_CAMINO', 'EN_MESA', 'ESPERANDO_RETIRO')"


def upgrade() -> None:
    op.execute(f"""UPDATE orders SET status = 'NO_RECOGIDO'
                   WHERE delivered_at IS NULL AND return_cause = 'timeout' AND status IN {IN_TRIP}""")
    op.execute(f"""UPDATE orders SET status = 'NO_ENTREGADO'
                   WHERE delivered_at IS NULL AND returned_at IS NOT NULL AND status IN {IN_TRIP}""")


def downgrade() -> None:
    pass   # statuses are plain text; nothing to undo structurally
