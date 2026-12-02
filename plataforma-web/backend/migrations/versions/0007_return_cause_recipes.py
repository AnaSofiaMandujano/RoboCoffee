"""Phase 6.1: orders.return_cause (why the robot left the table) and recipes (calibrated reference
weights overriding order_config.json). Additive only.

Revision ID: 0007
Revises: 0006
Create Date: 2026-11-30 07:18:15.337263+00:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0007'
down_revision = '0006'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('recipes',
    sa.Column('product_code', sa.String(length=10), nullable=False),
    sa.Column('nominal_weight_g', sa.Float(), nullable=True),
    sa.Column('tolerance_g', sa.Float(), nullable=False),
    sa.Column('samples', sa.Integer(), nullable=True),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('product_code', name=op.f('pk_recipes'))
    )
    op.add_column('orders', sa.Column('return_cause', sa.String(length=20), nullable=True))


def downgrade() -> None:
    op.drop_column('orders', 'return_cause')
    op.drop_table('recipes')
