"""Attach already-posted transactions to a new recurring schedule (owner-reviewed history)."""
from typing import Optional, Sequence

from sqlalchemy.orm import Session

from app.core.money import to_minor_units
from app.domain.balance_share import percent_to_micros
from app.domain.category_names import canonical_category
from app.domain.recurring import parse_iso_date, period_start
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution, RecurringRule, RecurringRuleAccount
from app.models.transaction import Transaction


class HistoryError(ValueError):
    pass


def attach_history(
    db: Session,
    *,
    user_id: int,
    piggy_bank_id: int,
    amount: Optional[float] = None,
    balance_percent: Optional[float] = None,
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
    if (amount is None) == (balance_percent is None):
        raise HistoryError("Give either amount or balance_percent")
    if balance_percent is not None and (currency or bank.currency) != bank.currency:
        raise HistoryError("A percentage of the balance uses the PiggyBank's own currency")
    anchor_day = parse_iso_date(start_date).day
    if flexible_date:
        next_run_date = period_start(next_run_date, frequency)
        anchor_day = parse_iso_date(next_run_date).day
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
        # In `currency` when given, else the PiggyBank's; 0 for a percentage (see RecurringRule).
        amount_minor=0 if amount is None else to_minor_units(amount),
        balance_percent_micros=None if balance_percent is None else percent_to_micros(balance_percent),
        type=tx_type,
        category=canonical_category(category),
        description=description,
        frequency=frequency,
        interval=interval,
        start_date=start_date,
        next_run_date=next_run_date,
        status=status,
        currency=currency or bank.currency,
        anchor_day=anchor_day,
        requires_confirmation=requires_confirmation or flexible_date,
        flexible_date=flexible_date,
    )
    rule.accounts = [RecurringRuleAccount(piggy_bank_id=bank.id, amount_minor=rule.amount_minor)]
    db.add(rule)
    db.flush()
    for tx in rows:
        tx.recurring_rule_id = rule.id
        db.add(RecurringExecution(rule_id=rule.id, scheduled_date=tx.date.date().isoformat(), transaction_id=tx.id))
    db.flush()
    return rule


def merge_schedules(db: Session, *, user_id: int, keep_id: int, merge_id: int) -> int:
    """Move one schedule's history into another and delete the emptied schedule.

    For a bill that was once tracked as two schedules because it moved between PiggyBanks.
    Transactions keep their amounts, dates, and PiggyBanks; the kept schedule keeps its settings.
    Returns how many transactions moved. The caller commits or rolls back.
    """
    if keep_id == merge_id:
        raise HistoryError("Choose two different schedules")
    rules = {
        rule.id: rule for rule in db.query(RecurringRule)
        .filter(RecurringRule.user_id == user_id, RecurringRule.id.in_([keep_id, merge_id]))
    }
    if len(rules) != 2:
        raise HistoryError(f"Schedules {keep_id} and {merge_id} are not both owned by user {user_id}")
    keep, merged = rules[keep_id], rules[merge_id]
    if merged.status not in {"stopped", "archived"}:
        raise HistoryError(f"Stop schedule {merge_id} before merging it")
    if (keep.direction > 0) != (merged.direction > 0):
        raise HistoryError("One schedule is income and the other spending")
    shared = {e.scheduled_date for e in keep.executions} & {e.scheduled_date for e in merged.executions}
    if shared:
        raise HistoryError(f"Both schedules ran on {sorted(shared)}")

    keep.start_date = min(keep.start_date, merged.start_date)  # anchor_day keeps the run day
    moved = db.query(Transaction).filter(Transaction.recurring_rule_id == merge_id).update(
        {Transaction.recurring_rule_id: keep_id}
    )
    db.query(RecurringExecution).filter(RecurringExecution.rule_id == merge_id).update(
        {RecurringExecution.rule_id: keep_id}
    )
    db.flush()
    db.expire(keep)
    db.expire(merged)  # so the delete cascade no longer sees the moved runs
    db.delete(merged)
    db.flush()
    return moved
