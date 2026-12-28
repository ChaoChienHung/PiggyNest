"""A limit for plan items.

``plan_allocations.limit_minor`` is the most a cap may hold, or the amount a goal item gives the goal
created for it; null means no limit, so existing plans are unchanged.

Revision ID: 0017_plan_item_limits
Revises: 0016_recurring_balance_percent
Create Date: 2026-12-28 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0017_plan_item_limits"
down_revision: Union[str, None] = "0016_recurring_balance_percent"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("plan_allocations", sa.Column("limit_minor", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    op.drop_column("plan_allocations", "limit_minor")
