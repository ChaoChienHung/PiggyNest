"""Goals: money kept for one purpose across all PiggyBanks, replacing pockets inside one PiggyBank.

- ``savings_goals`` and ``goal_changes`` take over every row of ``savings_pockets`` and
  ``pocket_changes`` with the same ids and amounts. A goal keeps its PiggyBank's currency but no
  longer belongs to that PiggyBank.
- Names become unique per user; a name used in several PiggyBanks gets its PiggyBank's name added.
- ``plan_allocations.pocket_ids_json`` is renamed ``goal_ids_json``, and targets that followed
  pockets become items of the new kind ``goal``.

Revision ID: 0013_goals
Revises: 0012_piggy_bank_target
Create Date: 2026-12-23 12:00:00
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0013_goals"
down_revision: Union[str, None] = "0012_piggy_bank_target"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _unique_name(name: str, bank_name: str, taken: set) -> str:
    candidate, number = name, 1
    while candidate.casefold() in taken:
        suffix = f" ({bank_name})" if number == 1 else f" ({bank_name} {number})"
        candidate = name[: 100 - len(suffix)] + suffix
        number += 1
    taken.add(candidate.casefold())
    return candidate


def upgrade() -> None:
    op.create_table(
        "savings_goals",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("currency", sa.String(10), nullable=False),
        sa.Column("initial_minor", sa.BigInteger(), nullable=False, server_default="0"),
        sa.Column("target_minor", sa.BigInteger(), nullable=True),
    )
    op.create_index("ix_savings_goals_id", "savings_goals", ["id"])
    op.create_index("ix_savings_goals_user_id", "savings_goals", ["user_id"])
    op.create_table(
        "goal_changes",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("goal_id", sa.Integer(), sa.ForeignKey("savings_goals.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("goal_id", "day", name="uq_goal_changes_goal_day"),
    )
    op.create_index("ix_goal_changes_id", "goal_changes", ["id"])

    conn = op.get_bind()
    taken: dict = {}
    for row in conn.execute(sa.text(
        "SELECT p.id, p.user_id, p.name, p.initial_minor, p.goal_minor, b.name AS bank_name, b.currency "
        "FROM savings_pockets p JOIN piggy_banks b ON b.id = p.piggy_bank_id ORDER BY p.id"
    )).mappings().all():
        conn.execute(
            sa.text(
                "INSERT INTO savings_goals (id, user_id, name, currency, initial_minor, target_minor) "
                "VALUES (:id, :user_id, :name, :currency, :initial_minor, :target_minor)"
            ),
            {
                "id": row["id"], "user_id": row["user_id"], "currency": row["currency"],
                "name": _unique_name(row["name"], row["bank_name"], taken.setdefault(row["user_id"], set())),
                "initial_minor": row["initial_minor"], "target_minor": row["goal_minor"],
            },
        )
    op.execute(
        "INSERT INTO goal_changes (id, goal_id, day, amount_minor) "
        "SELECT id, pocket_id, day, amount_minor FROM pocket_changes "
        "WHERE pocket_id IN (SELECT id FROM savings_goals)"
    )
    op.drop_table("pocket_changes")
    op.drop_table("savings_pockets")
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.alter_column("pocket_ids_json", new_column_name="goal_ids_json")
    op.execute("UPDATE plan_allocations SET kind = 'goal' WHERE kind = 'target' AND goal_ids_json <> '[]'")


def downgrade() -> None:
    """Goals do not know a PiggyBank, so each goes to the user's first one in its currency, else their first.

    Goals of a user without any PiggyBank cannot be kept.
    """
    with op.batch_alter_table("plan_allocations", schema=None) as batch_op:
        batch_op.alter_column("goal_ids_json", new_column_name="pocket_ids_json")
    op.execute("UPDATE plan_allocations SET kind = 'target' WHERE kind = 'goal'")
    op.create_table(
        "savings_pockets",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("piggy_bank_id", sa.Integer(), sa.ForeignKey("piggy_banks.id", ondelete="CASCADE"), nullable=False),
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
        sa.Column("pocket_id", sa.Integer(), sa.ForeignKey("savings_pockets.id", ondelete="CASCADE"), nullable=False),
        sa.Column("day", sa.Date(), nullable=False),
        sa.Column("amount_minor", sa.BigInteger(), nullable=False),
        sa.UniqueConstraint("pocket_id", "day", name="uq_pocket_changes_pocket_day"),
    )
    op.create_index("ix_pocket_changes_id", "pocket_changes", ["id"])
    op.execute(
        "INSERT INTO savings_pockets (id, user_id, piggy_bank_id, name, initial_minor, goal_minor) "
        "SELECT g.id, g.user_id, (SELECT b.id FROM piggy_banks b WHERE b.user_id = g.user_id "
        "ORDER BY b.currency <> g.currency, b.id LIMIT 1), g.name, g.initial_minor, g.target_minor "
        "FROM savings_goals g WHERE EXISTS (SELECT 1 FROM piggy_banks b WHERE b.user_id = g.user_id)"
    )
    op.execute(
        "INSERT INTO pocket_changes (id, pocket_id, day, amount_minor) "
        "SELECT id, goal_id, day, amount_minor FROM goal_changes "
        "WHERE goal_id IN (SELECT id FROM savings_pockets)"
    )
    op.drop_table("goal_changes")
    op.drop_table("savings_goals")
