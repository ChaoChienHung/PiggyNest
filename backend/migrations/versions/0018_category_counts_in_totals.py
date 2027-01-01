"""Choose which categories count as income and spending.

``categories.counts_in_totals`` is true for every existing category, so totals are unchanged until
the user turns one off.

Revision ID: 0018_category_counts_in_totals
Revises: 0017_plan_item_limits
Create Date: 2027-01-01 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0018_category_counts_in_totals"
down_revision: Union[str, None] = "0017_plan_item_limits"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # A pre-Alembic database without this table gets it from the current models, column included.
    if "counts_in_totals" in {column["name"] for column in sa.inspect(op.get_bind()).get_columns("categories")}:
        return
    op.add_column(
        "categories",
        sa.Column("counts_in_totals", sa.Boolean(), nullable=False, server_default=sa.true()),
    )


def downgrade() -> None:
    op.drop_column("categories", "counts_in_totals")
