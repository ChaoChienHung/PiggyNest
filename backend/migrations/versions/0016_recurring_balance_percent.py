"""Recurring rules sized as a percentage of their PiggyBank's balance.

``recurring_rules.balance_percent_micros`` holds the signed percentage in millionths of one
percent; null means a fixed amount, so existing rules are unchanged. A percentage rule keeps
``amount_minor`` at 0 and works its amount out at each run.

Revision ID: 0016_recurring_balance_percent
Revises: 0015_recurring_accounts
Create Date: 2026-12-27 13:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0016_recurring_balance_percent"
down_revision: Union[str, None] = "0015_recurring_accounts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("recurring_rules", sa.Column("balance_percent_micros", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    # Without the percentage these rules would post 0.00, so they must not run.
    op.execute(
        "UPDATE recurring_rules SET status = 'paused' "
        "WHERE balance_percent_micros IS NOT NULL AND status = 'active'"
    )
    op.drop_column("recurring_rules", "balance_percent_micros")
