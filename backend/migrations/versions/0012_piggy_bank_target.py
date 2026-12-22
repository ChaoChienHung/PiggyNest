"""Whole-PiggyBank target column. No longer used: every target is a savings pocket for one purpose.

Kept because databases already upgraded to it. Additive only; no existing row changes.

Revision ID: 0012_piggy_bank_target
Revises: 0011_savings_pockets
Create Date: 2026-12-23 01:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0012_piggy_bank_target"
down_revision: Union[str, None] = "0011_savings_pockets"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Databases bridged from before Alembic may already get this column from the current model.
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("piggy_banks")}
    if "target_minor" not in columns:
        op.add_column("piggy_banks", sa.Column("target_minor", sa.BigInteger(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("piggy_banks", schema=None) as batch_op:
        batch_op.drop_column("target_minor")
