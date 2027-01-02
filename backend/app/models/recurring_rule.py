from datetime import datetime
from typing import Optional

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.core.money import from_minor_units, to_minor_units
from app.db.base import Base


class RecurringRule(Base):
    """
    Recurring plan: what repeats, when, and which PiggyBanks pay it (`accounts`).

    `amount_minor` is the whole amount in the rule's own `currency`; the accounts' amounts add up
    to it. A rule loses an account when that PiggyBank is deleted; it then stays, paused, until
    its accounts cover the amount again.

    Calendar dates (`start_date`, `next_run_date`, `end_date`) are stored as ISO
    `YYYY-MM-DD` strings so timezone offsets never shift scheduled occurrences.
    """

    __tablename__ = "recurring_rules"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    # Signed share of the PiggyBank's balance, in millionths of one percent, worked out at each
    # run. Such a rule has one account in its own currency, and its amounts stay 0.
    balance_percent_micros: Mapped[Optional[int]] = mapped_column(BigInteger, nullable=True)
    type: Mapped[str] = mapped_column(String(50), nullable=False, default="expense")
    category: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    description: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    # Currency of `amount_minor` and of every account's amount. When a paying PiggyBank uses a
    # different one, runs go to the Pending Cart for the owner to confirm the charged amount.
    currency: Mapped[str] = mapped_column(String(10), nullable=False)
    # Stage every run in the Pending Cart for the owner to confirm (forced for cross-currency).
    requires_confirmation: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")
    # No fixed charge date: the rule's day is only when a run is staged, the expected date stays
    # empty, and the owner enters the real date when confirming. Implies requires_confirmation.
    flexible_date: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="0")

    # Days ahead to notify the owner of the next run; null for no reminder.
    remind_days: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # The run already announced, so a cleared reminder does not come back.
    reminded_run_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)

    # 'daily' | 'weekly' | 'monthly' | 'yearly'
    frequency: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly")
    interval: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    start_date: Mapped[str] = mapped_column(String(10), nullable=False)
    next_run_date: Mapped[str] = mapped_column(String(10), nullable=False, index=True)
    end_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    # Day of month that monthly and yearly runs return to after a shorter month.
    anchor_day: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")

    # 'active' | 'paused' | 'stopped' | 'archived'
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="active", server_default="active", index=True)

    created_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

    accounts = relationship(
        "RecurringRuleAccount",
        back_populates="rule",
        cascade="all, delete-orphan",
        order_by="RecurringRuleAccount.sort_order, RecurringRuleAccount.id",
    )
    executions = relationship("RecurringExecution", back_populates="rule", cascade="all, delete-orphan")

    @property
    def amount(self) -> float:
        return from_minor_units(self.amount_minor)

    @amount.setter
    def amount(self, value: float) -> None:
        self.amount_minor = to_minor_units(value)

    @property
    def balance_percent(self) -> Optional[float]:
        micros = self.balance_percent_micros
        return None if micros is None else micros / 1_000_000

    @property
    def direction(self) -> int:
        """Positive for money in, negative for money out."""
        return self.amount_minor if self.balance_percent_micros is None else self.balance_percent_micros

    @property
    def is_covered(self) -> bool:
        """Whether the accounts pay exactly the whole amount, so the rule can run."""
        return bool(self.accounts) and sum(a.amount_minor for a in self.accounts) == self.amount_minor


class RecurringRuleAccount(Base):
    """The part of a rule that one PiggyBank pays (or receives), in the rule's currency."""

    __tablename__ = "recurring_rule_accounts"
    __table_args__ = (UniqueConstraint("rule_id", "piggy_bank_id", name="uq_recurring_rule_account"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    rule_id: Mapped[int] = mapped_column(Integer, ForeignKey("recurring_rules.id", ondelete="CASCADE"), nullable=False, index=True)
    piggy_bank_id: Mapped[int] = mapped_column(Integer, ForeignKey("piggy_banks.id", ondelete="CASCADE"), nullable=False, index=True)
    amount_minor: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")

    rule = relationship("RecurringRule", back_populates="accounts")
    piggy_bank = relationship("PiggyBank")


class RecurringExecution(Base):
    """
    Idempotency ledger recording each executed occurrence of a RecurringRule.

    A run paid from several PiggyBanks has one row per account, numbered by `leg`. Leg 0 always
    exists, so the unique key stops a date from running twice.
    """

    __tablename__ = "recurring_executions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    rule_id: Mapped[int] = mapped_column(Integer, ForeignKey("recurring_rules.id", ondelete="CASCADE"), nullable=False, index=True)
    scheduled_date: Mapped[str] = mapped_column(String(10), nullable=False)
    leg: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    transaction_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("transactions.id", ondelete="SET NULL"), nullable=True
    )
    # Set when the occurrence was staged in the Pending Cart instead of posted.
    pending_transaction_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("pending_transactions.id", ondelete="SET NULL"), nullable=True, index=True
    )
    executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), server_default=func.now())

    rule = relationship("RecurringRule", back_populates="executions")

    __table_args__ = (
        UniqueConstraint("rule_id", "scheduled_date", "leg", name="uq_recurring_rule_date_leg"),
    )
