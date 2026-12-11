from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base


class MonthlyPlan(Base):
    """Per-user monthly income allocation and savings goal configuration."""

    __tablename__ = "monthly_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    income_mode: Mapped[str] = mapped_column(String(20), nullable=False, default="actual", server_default="actual")
    manual_income_minor: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    savings_target_pct: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("20.00"), server_default="20.00"
    )
    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())

    allocations = relationship(
        "PlanAllocation",
        back_populates="plan",
        cascade="all, delete-orphan",
        order_by="PlanAllocation.sort_order, PlanAllocation.id",
    )


class PlanAllocation(Base):
    """Named spending bucket with percentage target and mapped transaction categories."""

    __tablename__ = "plan_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    plan_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("monthly_plans.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    percentage: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    categories_json: Mapped[str] = mapped_column(Text, nullable=False, default="[]", server_default="[]")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    plan = relationship("MonthlyPlan", back_populates="allocations")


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
