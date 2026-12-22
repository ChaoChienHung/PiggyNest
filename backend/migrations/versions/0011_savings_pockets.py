"""Savings pockets: named shares of a PiggyBank's balance, and plan targets that follow them.

- ``savings_pockets``: one purpose inside one PiggyBank, with its starting amount and optional goal.
- ``pocket_changes``: later adjustments by day; a pocket holds its starting amount plus these.
- ``plan_allocations.pocket_ids_json``: pockets a target follows instead of whole PiggyBanks.

Additive only; no existing row changes.

Revision ID: 0011_savings_pockets
Revises: 0010_market_rates
Create Date: 2026-12-22 23:30:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0011_savings_pockets"
down_revision: Union[str, None] = "0010_market_rates"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "savings_pockets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "piggy_bank_id", sa.Integer(), sa.ForeignKey("piggy_banks.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("initial_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("goal_minor", sa.BigInteger(), nullable=True),
    )
    op.create_index("ix_savings_pockets_id", "savings_pockets", ["id"])
    op.create_index("ix_savings_pockets_user_id", "savings_pockets", ["user_id"])
    op.create_index("ix_savings_pockets_piggy_bank_id", "savings_pockets", ["piggy_bank_id"])
    op.create_table(
        "pocket_changes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column(
            "pocket_id", sa.Integer(), sa.ForeignKey("savings_pockets.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("pocket_id", "day", name="uq_pocket_changes_pocket_day"),
    )
    op.create_index("ix_pocket_changes_id", "pocket_changes", ["id"])
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.add_column(sa.Column("pocket_ids_json", sa.Text(), nullable=False, server_default="[]"))


def downgrade() -> None:
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.drop_column("pocket_ids_json")
    op.drop_table("pocket_changes")
    op.drop_table("savings_pockets")
