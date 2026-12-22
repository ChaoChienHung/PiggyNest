from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import BigInteger, Boolean, Date, DateTime, ForeignKey, Index, Integer, Numeric, String, Text, UniqueConstraint, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base


class MonthlyPlan(Base):
    """Per-user financial plan with a cadence (daily/weekly/monthly/yearly) counted from ``start_date``.

    The table keeps its historical ``monthly_plans`` name. ``user_id`` is not unique so a user
    may store multiple saved plans, while ``uq_monthly_plans_one_active_per_user`` enforces at
    most one active (``is_active = True``) plan per user at a time.
    """

    __tablename__ = "monthly_plans"
    __table_args__ = (
        Index(
            "uq_monthly_plans_one_active_per_user",
            "user_id",
            unique=True,
            sqlite_where=text("is_active = 1"),
            postgresql_where=text("is_active = true"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False, default="My Plan", server_default="My Plan")
    period: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly", server_default="monthly")
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    income_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="actual", server_default="actual")
    manual_income_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0", index=True)
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())

    allocations = relationship(
        "PlanAllocation",
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="PlanAllocation.sort_order, PlanAllocation.id",
    )


class PlanAllocation(Base):
    """One plan item with its own cycle (``period``), counted from the plan's start date.

    ``kind`` is ``cap`` (spend at most the budget in the mapped ``categories``) or ``target``
    (grow the balance of the PiggyBanks in ``piggy_bank_ids`` by at least the budget, or of the
    savings pockets in ``pocket_ids`` instead).
    Exactly one of ``percentage`` (share of income converted to the item's period) or
    ``amount_minor`` (fixed amount per item period; requires a manual expected income) is set.
    """

    __tablename__ = "plan_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    plan_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("monthly_plans.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    percentage: Mapped[Optional[Decimal]] = mapped_column(Numeric(5, 2), nullable=True)
    amount_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    kind: Mapped[str] = mapped_column(String(10), nullable=False, default="cap", server_default="cap")
    period: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly", server_default="monthly")
    categories_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    piggy_bank_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    pocket_ids_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    plan = relationship("MonthlyPlan", back_populates="allocations")


class SavingsPocket(Base):
    """A named share of one PiggyBank's balance, such as an emergency fund.

    PiggyBanks record where money really is; pockets only say what part of it is for, so they
    never touch transactions. The pocket holds ``initial_minor`` plus its changes, in the
    PiggyBank's currency.
    """

    __tablename__ = "savings_pockets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    piggy_bank_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("piggy_banks.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    initial_minor: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0, server_default="0")
    goal_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)

    changes = relationship("PocketChange", cascade="all, delete-orphan", order_by="PocketChange.day")

    @property
    def amount_minor(self) -> int:
        return self.initial_minor + sum(change.amount_minor for change in self.changes)


class PocketChange(Base):
    """The net amount moved into (or out of) a pocket on one day."""

    __tablename__ = "pocket_changes"
    __table_args__ = (UniqueConstraint("pocket_id", "day", name="uq_pocket_changes_pocket_day"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    pocket_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("savings_pockets.id", ondelete="CASCADE"), nullable=False
    )
    day: Mapped[date] = mapped_column(Date, nullable=False)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)


class FinanceNote(Base):
    """User-owned freeform financial planning note with optional pin state."""

    __tablename__ = "finance_notes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False, default="", server_default="")
    is_pinned: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0", index=True)
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())
