"""Give each plan item a kind, its own cycle, and target PiggyBanks.

- ``kind``: ``cap`` (spend at most, measured by categories) or ``target`` (save at least,
  measured by transfers into PiggyBanks). Existing items stay caps.
- ``period``: the item's own cycle, counted from the plan's start date. Existing items take
  their plan's period, so their budgets do not change.
- ``piggy_bank_ids_json``: the PiggyBanks a target saves into (JSON list, ``[]`` for caps).

Downgrading drops the three columns: targets become caps and items lose their own cycle.

Revision ID: 0006_plan_item_kind_period_banks
Revises: 0005_plan_period_start_amounts
Create Date: 2026-12-13 18:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006_plan_item_kind_period_banks"
down_revision: Union[str, None] = "0005_plan_period_start_amounts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.add_column(sa.Column("kind", sa.String(length=10), nullable=False, server_default="cap"))
        batch_op.add_column(sa.Column("period", sa.String(length=20), nullable=False, server_default="monthly"))
        batch_op.add_column(sa.Column("piggy_bank_ids_json", sa.Text(), nullable=False, server_default="[]"))

    op.execute(
        sa.text(
            "UPDATE plan_allocations SET period = "
            "(SELECT monthly_plans.period FROM monthly_plans WHERE monthly_plans.id = plan_allocations.plan_id)"
        )
    )


def downgrade() -> None:
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.drop_column("piggy_bank_ids_json")
        batch_op.drop_column("period")
        batch_op.drop_column("kind")
