"""Add plan name/period/start date and fixed-amount items; fold savings target into an item.

- ``monthly_plans`` gains ``name``, ``period`` (daily / weekly / monthly / yearly; existing plans
  become ``monthly``) and ``start_date`` (existing plans start on the first day of the month they
  were created in), and drops the one-plan-per-user unique constraint so multiple plans can be
  added later (the API still serves one plan per user).
- ``plan_allocations`` gains ``amount_minor``; ``percentage`` becomes nullable because every item
  is a budget cap sized either as a percentage or as a fixed amount.
- Each plan's ``savings_target_pct`` (when above 0) becomes an ordinary item named ``Savings`` at
  the top of the list, then the column is dropped.

Revision ID: 0005_plan_period_start_amounts
Revises: 0004_planning_and_notes
Create Date: 2026-12-13 12:00:00
"""
from datetime import date
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005_plan_period_start_amounts"
down_revision: Union[str, None] = "0004_planning_and_notes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NAMING_CONVENTION = {"uq": "uq_%(table_name)s_%(column_0_name)s"}


def upgrade() -> None:
    bind = op.get_bind()

    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.add_column(sa.Column("amount_minor", sa.BigInteger(), nullable=True))
        batch_op.alter_column("percentage", existing_type=sa.Numeric(precision=5, scale=2), nullable=True)

    plans = bind.execute(sa.text("SELECT id, savings_target_pct FROM monthly_plans")).fetchall()
    for plan_id, savings_pct in plans:
        if savings_pct is None or float(savings_pct) <= 0:
            continue
        names = {
            (row[0] or "").casefold()
            for row in bind.execute(
                sa.text("SELECT name FROM plan_allocations WHERE plan_id = :pid"), {"pid": plan_id}
            )
        }
        name = "Savings" if "savings" not in names else "Savings Target"
        bind.execute(
            sa.text("UPDATE plan_allocations SET sort_order = sort_order + 1 WHERE plan_id = :pid"),
            {"pid": plan_id},
        )
        bind.execute(
            sa.text(
                "INSERT INTO plan_allocations (plan_id, name, percentage, categories_json, sort_order) "
                "VALUES (:pid, :name, :pct, '[]', 0)"
            ),
            {"pid": plan_id, "name": name, "pct": savings_pct},
        )

    op.drop_index("ix_monthly_plans_user_id", table_name="monthly_plans")
    with op.batch_alter_table(
        "monthly_plans", schema=None, naming_convention=NAMING_CONVENTION
    ) as batch_op:
        batch_op.drop_constraint("uq_monthly_plans_user_id", type_="unique")
        batch_op.add_column(sa.Column("name", sa.String(length=100), nullable=False, server_default="My Plan"))
        batch_op.add_column(sa.Column("period", sa.String(length=20), nullable=False, server_default="monthly"))
        batch_op.add_column(sa.Column("start_date", sa.Date(), nullable=True))
        batch_op.drop_column("savings_target_pct")
    op.create_index("ix_monthly_plans_user_id", "monthly_plans", ["user_id"], unique=False)

    today = date.today()
    for plan_id, created_at in bind.execute(sa.text("SELECT id, created_at FROM monthly_plans")).fetchall():
        created = str(created_at)[:10] if created_at else ""
        try:
            year, month = int(created[0:4]), int(created[5:7])
        except ValueError:
            year, month = today.year, today.month
        bind.execute(
            sa.text("UPDATE monthly_plans SET start_date = :start WHERE id = :pid"),
            {"start": date(year, month, 1).isoformat(), "pid": plan_id},
        )
    with op.batch_alter_table("monthly_plans", schema=None) as batch_op:
        batch_op.alter_column("start_date", existing_type=sa.Date(), nullable=False)


def downgrade() -> None:
    bind = op.get_bind()

    with op.batch_alter_table("monthly_plans", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("savings_target_pct", sa.Numeric(precision=5, scale=2), nullable=False, server_default="0")
        )

    # Lossy by design: fixed-amount items have no percentage in the old schema, and only items
    # named "Savings" (as created by upgrade) are folded back into savings_target_pct.
    bind.execute(sa.text("DELETE FROM plan_allocations WHERE percentage IS NULL"))
    rows = bind.execute(
        sa.text("SELECT id, plan_id, percentage FROM plan_allocations WHERE lower(name) = 'savings'")
    ).fetchall()
    for alloc_id, plan_id, pct in rows:
        bind.execute(
            sa.text("UPDATE monthly_plans SET savings_target_pct = :pct WHERE id = :pid"),
            {"pct": pct, "pid": plan_id},
        )
        bind.execute(sa.text("DELETE FROM plan_allocations WHERE id = :aid"), {"aid": alloc_id})

    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.alter_column("percentage", existing_type=sa.Numeric(precision=5, scale=2), nullable=False)
        batch_op.drop_column("amount_minor")

    op.drop_index("ix_monthly_plans_user_id", table_name="monthly_plans")
    with op.batch_alter_table("monthly_plans", schema=None) as batch_op:
        batch_op.drop_column("start_date")
        batch_op.drop_column("period")
        batch_op.drop_column("name")
        batch_op.create_unique_constraint("uq_monthly_plans_user_id", ["user_id"])
    op.create_index("ix_monthly_plans_user_id", "monthly_plans", ["user_id"], unique=True)
