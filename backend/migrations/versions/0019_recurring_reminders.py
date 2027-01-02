"""Optional reminders before a recurring schedule runs.

``recurring_rules.remind_days`` is how many days ahead to notify the owner; null, the default,
means no reminder. ``reminded_run_date`` remembers the run already announced, so clearing the
notification does not bring it back.

Revision ID: 0019_recurring_reminders
Revises: 0018_category_counts_in_totals
Create Date: 2027-01-02 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0019_recurring_reminders"
down_revision: Union[str, None] = "0018_category_counts_in_totals"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("recurring_rules", sa.Column("remind_days", sa.Integer(), nullable=True))
    op.add_column("recurring_rules", sa.Column("reminded_run_date", sa.String(length=10), nullable=True))


def downgrade() -> None:
    op.drop_column("recurring_rules", "reminded_run_date")
    op.drop_column("recurring_rules", "remind_days")
