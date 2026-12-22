"""Let a plan choose which categories count as its income (empty = all income).

Revision ID: 0014_plan_income_categories
Revises: 0013_goals
Create Date: 2026-12-23 15:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0014_plan_income_categories"
down_revision: Union[str, None] = "0013_goals"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "monthly_plans", sa.Column("income_categories_json", sa.Text(), nullable=False, server_default="[]")
    )


def downgrade() -> None:
    op.drop_column("monthly_plans", "income_categories_json")
