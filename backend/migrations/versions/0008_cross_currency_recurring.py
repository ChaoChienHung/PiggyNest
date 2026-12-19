"""Cross-currency recurring schedules settled through the Pending Cart.

- ``recurring_rules.currency``: the schedule's own currency (NULL = its PiggyBank's currency,
  so every existing rule keeps its behavior).
- ``pending_transactions.original_amount_minor`` / ``original_currency`` and the same pair on
  ``transactions``: the foreign amount a cross-currency entry was charged in. ``amount_minor``
  stays the PiggyBank-currency amount the owner confirmed; it is the only amount balances and
  reports sum, so later rate edits never change a posted entry. NULL on all existing rows.
- ``recurring_executions.pending_transaction_id``: the Pending Cart item a cross-currency
  occurrence created, so confirming it links the posted transaction back to its schedule.

All columns are nullable and additive; downgrading drops them.

Revision ID: 0008_cross_currency_recurring
Revises: 0007_plan_is_active
Create Date: 2026-12-19 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008_cross_currency_recurring"
down_revision: Union[str, None] = "0007_plan_is_active"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.add_column(sa.Column("currency", sa.String(length=10), nullable=True))
    for table in ("pending_transactions", "transactions"):
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.add_column(sa.Column("original_amount_minor", sa.BigInteger(), nullable=True))
            batch_op.add_column(sa.Column("original_currency", sa.String(length=10), nullable=True))
    with op.batch_alter_table("recurring_executions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("pending_transaction_id", sa.Integer(), nullable=True))
        batch_op.create_index("ix_recurring_executions_pending_transaction_id", ["pending_transaction_id"])
        batch_op.create_foreign_key(
            "fk_recurring_executions_pending_transaction_id",
            "pending_transactions",
            ["pending_transaction_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    with op.batch_alter_table("recurring_executions", schema=None) as batch_op:
        batch_op.drop_constraint("fk_recurring_executions_pending_transaction_id", type_="foreignkey")
        batch_op.drop_index("ix_recurring_executions_pending_transaction_id")
        batch_op.drop_column("pending_transaction_id")
    for table in ("transactions", "pending_transactions"):
        with op.batch_alter_table(table, schema=None) as batch_op:
            batch_op.drop_column("original_currency")
            batch_op.drop_column("original_amount_minor")
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.drop_column("currency")
