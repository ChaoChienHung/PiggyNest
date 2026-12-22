"""Daily web exchange rates, with user rates kept as overrides.

- ``market_rates``: the latest web quote per currency, shared by all users.
- ``currency_rates.is_default``: marks the seeded ``1 SGD = 24`` starting rate, which is only a
  fallback. Existing SGD rows still at exactly 24 are marked as that default; every other saved
  rate stays a manual rate and keeps priority over the web rate. No rate is changed or removed.

Revision ID: 0010_market_rates
Revises: 0009_recurring_confirm_flexible
Create Date: 2026-12-22 21:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0010_market_rates"
down_revision: Union[str, None] = "0009_recurring_confirm_flexible"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "market_rates",
        sa.Column("currency", sa.String(10), primary_key=True),
        sa.Column("rate_to_ntd", sa.Numeric(24, 12), nullable=False),
        sa.Column("rate_date", sa.Date(), nullable=False),
        sa.Column("fetched_at", sa.DateTime(), nullable=False),
    )
    # Databases bridged from before Alembic already get this column from the current model.
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("currency_rates")}
    if "is_default" not in columns:
        with op.batch_alter_table("currency_rates", schema=None) as batch_op:
            batch_op.add_column(sa.Column("is_default", sa.Boolean(), nullable=False, server_default="0"))
    op.execute("UPDATE currency_rates SET is_default = 1 WHERE currency = 'SGD' AND rate_to_ntd = 24")


def downgrade() -> None:
    with op.batch_alter_table("currency_rates", schema=None) as batch_op:
        batch_op.drop_column("is_default")
    op.drop_table("market_rates")
