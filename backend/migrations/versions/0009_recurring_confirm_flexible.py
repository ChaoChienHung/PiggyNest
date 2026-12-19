"""Recurring rules that wait for confirmation and rules without a fixed charge date.

- ``recurring_rules.requires_confirmation``: stage each run in the Pending Cart instead of posting
  it (always true in effect for a cross-currency rule).
- ``recurring_rules.flexible_date``: the rule's day is only when a run is staged; the pending
  item's expected date stays empty and the owner enters the real charge date when confirming.
  Implies ``requires_confirmation``.

Both default to false, so existing rules keep posting automatically on their dates.

Revision ID: 0009_recurring_confirm_flexible
Revises: 0008_cross_currency_recurring
Create Date: 2026-12-19 18:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0009_recurring_confirm_flexible"
down_revision: Union[str, None] = "0008_cross_currency_recurring"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.add_column(sa.Column("requires_confirmation", sa.Boolean(), nullable=False, server_default="0"))
        batch_op.add_column(sa.Column("flexible_date", sa.Boolean(), nullable=False, server_default="0"))


def downgrade() -> None:
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.drop_column("flexible_date")
        batch_op.drop_column("requires_confirmation")
