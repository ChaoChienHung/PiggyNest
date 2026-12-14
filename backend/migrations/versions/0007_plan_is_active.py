"""Add is_active to monthly_plans and enforce at most one active plan per user.

- ``monthly_plans.is_active`` tracks whether a saved plan is currently enabled (default ``0``).
- Existing users' oldest saved plan (smallest ``id`` per ``user_id``) is marked active so their
  single-plan behavior stays unchanged after upgrading.
- Partial unique index ``uq_monthly_plans_one_active_per_user`` guarantees at most one active plan
  per user while allowing multiple inactive plans or zero active plans.

Downgrading drops the indexes and the ``is_active`` column.

Revision ID: 0007_plan_is_active
Revises: 0006_plan_item_kind_period_banks
Create Date: 2026-12-14 14:25:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0007_plan_is_active"
down_revision: Union[str, None] = "0006_plan_item_kind_period_banks"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("monthly_plans", schema=None) as batch_op:
        batch_op.add_column(sa.Column("is_active", sa.Boolean(), nullable=False, server_default="0"))

    op.execute(
        sa.text(
            "UPDATE monthly_plans SET is_active = 1 "
            "WHERE id IN (SELECT MIN(id) FROM monthly_plans GROUP BY user_id)"
        )
    )

    op.create_index("ix_monthly_plans_is_active", "monthly_plans", ["is_active"], unique=False)
    op.create_index(
        "uq_monthly_plans_one_active_per_user",
        "monthly_plans",
        ["user_id"],
        unique=True,
        sqlite_where=sa.text("is_active = 1"),
        postgresql_where=sa.text("is_active = true"),
    )


def downgrade() -> None:
    op.drop_index("uq_monthly_plans_one_active_per_user", table_name="monthly_plans")
    op.drop_index("ix_monthly_plans_is_active", table_name="monthly_plans")
    with op.batch_alter_table("monthly_plans", schema=None) as batch_op:
        batch_op.drop_column("is_active")
