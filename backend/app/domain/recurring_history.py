"""Attach already-posted transactions to a new recurring schedule (owner-reviewed history)."""
from typing import Optional, Sequence

from sqlalchemy.orm import Session

from app.core.money import to_minor_units
from app.domain.category_names import canonical_category
from app.domain.recurring import parse_iso_date
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution, RecurringRule
from app.models.transaction import Transaction


class HistoryError(ValueError):
    pass


def attach_history(
    db: Session,
    *,
    user_id: int,
    piggy_bank_id: int,
    amount: float,
    tx_type: str,
    category: Optional[str],
    description: Optional[str],
    frequency: str,
    start_date: str,
    next_run_date: str,
    transaction_ids: Sequence[int],
    status: str = "active",
    interval: int = 1,
    currency: Optional[str] = None,
    requires_confirmation: bool = False,
    flexible_date: bool = False,
) -> RecurringRule:
    """Create a schedule and mark each listed past transaction as one of its runs.

    `start_date` fixes the schedule's anchor day (e.g. the 5th); `next_run_date` is its first
    future run, so nothing listed is posted again. Each linked transaction gets an execution row
    on its own date. Nothing is committed here; the caller commits or rolls back.
    """
    bank = db.query(PiggyBank).filter(PiggyBank.id == piggy_bank_id, PiggyBank.user_id == user_id).first()
    if bank is None:
        raise HistoryError(f"PiggyBank {piggy_bank_id} is not owned by user {user_id}")
    if status not in {"active", "paused", "stopped"}:
        raise HistoryError(f"Invalid status {status}")
    parse_iso_date(start_date)
    if parse_iso_date(next_run_date) <= parse_iso_date(start_date):
        raise HistoryError("next_run_date must be after start_date")
    if len(set(transaction_ids)) != len(transaction_ids) or not transaction_ids:
        raise HistoryError("List each transaction ID once")

    rows = (
        db.query(Transaction)
        .join(PiggyBank)
        .filter(Transaction.id.in_(transaction_ids), PiggyBank.user_id == user_id)
        .all()
    )
    found = {tx.id: tx for tx in rows}
    missing = sorted(set(transaction_ids) - set(found))
    if missing:
        raise HistoryError(f"Transactions not found for user {user_id}: {missing}")
    for tx in rows:
        if tx.recurring_rule_id is not None:
            raise HistoryError(f"Transaction {tx.id} already belongs to schedule {tx.recurring_rule_id}")
        if tx.transfer_group_id is not None or tx.type == "transfer":
            raise HistoryError(f"Transaction {tx.id} is a PiggyBank transfer")
        if tx.date.date().isoformat() >= next_run_date:
            raise HistoryError(f"Transaction {tx.id} is not before next_run_date")
    days = [tx.date.date().isoformat() for tx in rows]
    if len(set(days)) != len(days):
        raise HistoryError("Two listed transactions share a date")

    rule = RecurringRule(
        user_id=user_id,
        piggy_bank_id=bank.id,
        amount_minor=to_minor_units(amount),  # in `currency` when given, else the PiggyBank's
        type=tx_type,
        category=canonical_category(category),
        description=description,
        frequency=frequency,
        interval=interval,
        start_date=start_date,
        next_run_date=next_run_date,
        status=status,
        currency=currency if currency and currency != bank.currency else None,
        requires_confirmation=requires_confirmation or flexible_date,
        flexible_date=flexible_date,
    )
    db.add(rule)
    db.flush()
    for tx in rows:
        tx.recurring_rule_id = rule.id
        db.add(RecurringExecution(rule_id=rule.id, scheduled_date=tx.date.date().isoformat(), transaction_id=tx.id))
    db.flush()
    return rule
