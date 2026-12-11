"""Add module toggles on users, monthly_plans, plan_allocations, and finance_notes.

Revision ID: 0004_planning_and_notes
Revises: 0003_pending_notif_recurring
Create Date: 2026-12-11 23:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_planning_and_notes"
down_revision: Union[str, None] = "0003_pending_notif_recurring"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("monthly_planning_enabled", sa.Boolean(), nullable=False, server_default="0")
        )
        batch_op.add_column(
            sa.Column("finance_notes_enabled", sa.Boolean(), nullable=False, server_default="0")
        )

    op.create_table(
        "monthly_plans",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("income_mode", sa.String(length=20), nullable=False, server_default="actual"),
        sa.Column("manual_income_minor", sa.BigInteger(), nullable=True),
        sa.Column("savings_target_pct", sa.Numeric(precision=5, scale=2), nullable=False, server_default="20.00"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id"),
    )
    op.create_index("ix_monthly_plans_id", "monthly_plans", ["id"])
    op.create_index("ix_monthly_plans_user_id", "monthly_plans", ["user_id"], unique=True)

    op.create_table(
        "plan_allocations",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("plan_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=100), nullable=False),
        sa.Column("percentage", sa.Numeric(precision=5, scale=2), nullable=False),
        sa.Column("categories_json", sa.Text(), nullable=False, server_default="[]"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["plan_id"], ["monthly_plans.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_plan_allocations_id", "plan_allocations", ["id"])
    op.create_index("ix_plan_allocations_plan_id", "plan_allocations", ["plan_id"])

    op.create_table(
        "finance_notes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("content", sa.Text(), nullable=False, server_default=""),
        sa.Column("is_pinned", sa.Boolean(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("CURRENT_TIMESTAMP"), nullable=True),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_finance_notes_id", "finance_notes", ["id"])
    op.create_index("ix_finance_notes_user_id", "finance_notes", ["user_id"])
    op.create_index("ix_finance_notes_is_pinned", "finance_notes", ["is_pinned"])


def downgrade() -> None:
    op.drop_table("finance_notes")
    op.drop_table("plan_allocations")
    op.drop_table("monthly_plans")

    with op.batch_alter_table("users", schema=None) as batch_op:
        batch_op.drop_column("finance_notes_enabled")
        batch_op.drop_column("monthly_planning_enabled")
