"""Recurring schedules become plans that can be paid from several PiggyBanks.

- ``recurring_rule_accounts``: how much of a rule each PiggyBank pays, in the rule's currency.
  Replaces ``recurring_rules.piggy_bank_id``; every existing rule keeps its PiggyBank and amount.
- ``recurring_rules.currency`` is always set (it was NULL for the PiggyBank's own currency).
- ``recurring_rules.anchor_day``: day of month runs return to after a shorter month, so the day
  can change without rewriting ``start_date``.
- Schedules whose date varies move their next run to the first day of its month, week, or year.
- ``recurring_executions.leg``: position of the account a row belongs to; leg 0 always exists,
  so the unique key still stops a date from running twice.

Downgrading is refused while a rule has several accounts or none, because the old column cannot
hold them.

Revision ID: 0015_recurring_accounts
Revises: 0014_plan_income_categories
Create Date: 2026-12-26 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0015_recurring_accounts"
down_revision: Union[str, None] = "0014_plan_income_categories"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "recurring_rule_accounts",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("rule_id", sa.Integer(), nullable=False),
        sa.Column("piggy_bank_id", sa.Integer(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default="0"),
        sa.ForeignKeyConstraint(["rule_id"], ["recurring_rules.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["piggy_bank_id"], ["piggy_banks.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("rule_id", "piggy_bank_id", name="uq_recurring_rule_account"),
    )
    op.create_index("ix_recurring_rule_accounts_rule_id", "recurring_rule_accounts", ["rule_id"])
    op.create_index("ix_recurring_rule_accounts_piggy_bank_id", "recurring_rule_accounts", ["piggy_bank_id"])
    op.execute(
        "INSERT INTO recurring_rule_accounts (rule_id, piggy_bank_id, amount_minor, sort_order) "
        "SELECT id, piggy_bank_id, amount_minor, 0 FROM recurring_rules"
    )
    op.execute(
        "UPDATE recurring_rules SET currency = "
        "(SELECT currency FROM piggy_banks WHERE piggy_banks.id = recurring_rules.piggy_bank_id) "
        "WHERE currency IS NULL"
    )
    op.add_column("recurring_rules", sa.Column("anchor_day", sa.Integer(), nullable=False, server_default="1"))
    op.execute("UPDATE recurring_rules SET anchor_day = CAST(substr(start_date, 9, 2) AS INTEGER)")
    # A varying date is now staged on the first day of its period; daily runs do not move.
    op.execute(
        "UPDATE recurring_rules SET anchor_day = 1, next_run_date = CASE frequency "
        "WHEN 'yearly' THEN substr(next_run_date, 1, 4) || '-01-01' "
        "ELSE substr(next_run_date, 1, 7) || '-01' END "
        "WHERE flexible_date = 1 AND status IN ('active', 'paused') AND frequency IN ('monthly', 'yearly')"
    )
    op.execute(
        "UPDATE recurring_rules SET next_run_date = date(next_run_date, '-6 days', 'weekday 1') "
        "WHERE flexible_date = 1 AND status IN ('active', 'paused') AND frequency = 'weekly'"
    )
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.drop_index("ix_recurring_rules_piggy_bank_id")
        batch_op.drop_column("piggy_bank_id")
        batch_op.alter_column("currency", existing_type=sa.String(length=10), nullable=False)
    with op.batch_alter_table("recurring_executions", schema=None) as batch_op:
        batch_op.add_column(sa.Column("leg", sa.Integer(), nullable=False, server_default="0"))
        batch_op.drop_constraint("uq_recurring_rule_date", type_="unique")
        batch_op.create_unique_constraint("uq_recurring_rule_date_leg", ["rule_id", "scheduled_date", "leg"])


def downgrade() -> None:
    bind = op.get_bind()
    unfit = bind.execute(sa.text(
        "SELECT count(*) FROM recurring_rules r WHERE "
        "(SELECT count(*) FROM recurring_rule_accounts a WHERE a.rule_id = r.id) <> 1"
    )).scalar()
    split_runs = bind.execute(sa.text("SELECT count(*) FROM recurring_executions WHERE leg > 0")).scalar()
    if unfit or split_runs:
        raise RuntimeError("Cannot downgrade: a recurring schedule is, or was, not paid from exactly one PiggyBank")

    with op.batch_alter_table("recurring_executions", schema=None) as batch_op:
        batch_op.drop_constraint("uq_recurring_rule_date_leg", type_="unique")
        batch_op.drop_column("leg")
        batch_op.create_unique_constraint("uq_recurring_rule_date", ["rule_id", "scheduled_date"])
    op.add_column("recurring_rules", sa.Column("piggy_bank_id", sa.Integer(), nullable=True))
    op.execute(
        "UPDATE recurring_rules SET piggy_bank_id = "
        "(SELECT piggy_bank_id FROM recurring_rule_accounts a WHERE a.rule_id = recurring_rules.id)"
    )
    with op.batch_alter_table("recurring_rules", schema=None) as batch_op:
        batch_op.alter_column("piggy_bank_id", existing_type=sa.Integer(), nullable=False)
        batch_op.alter_column("currency", existing_type=sa.String(length=10), nullable=True)
        batch_op.create_foreign_key(
            "fk_recurring_rules_piggy_bank_id", "piggy_banks", ["piggy_bank_id"], ["id"], ondelete="CASCADE"
        )
        batch_op.create_index("ix_recurring_rules_piggy_bank_id", ["piggy_bank_id"])
        batch_op.drop_column("anchor_day")
    op.execute(
        "UPDATE recurring_rules SET currency = NULL WHERE currency = "
        "(SELECT currency FROM piggy_banks WHERE piggy_banks.id = recurring_rules.piggy_bank_id)"
    )
    op.drop_table("recurring_rule_accounts")
