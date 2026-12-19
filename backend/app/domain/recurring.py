import calendar
from datetime import date, datetime, timedelta
from typing import List, Optional

from sqlalchemy.orm import Session

from app.domain.category_names import canonical_category
from app.domain.fx import estimate_minor, rates_to_ntd
from app.models.pending_transaction import PendingTransaction
from app.domain.notifications import create_notification
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution, RecurringRule
from app.models.transaction import Transaction

MAX_CATCHUP_OCCURRENCES = 366


def parse_iso_date(value: str) -> date:
    return date.fromisoformat(value[:10])


def advance_date(
    current: str,
    frequency: str,
    interval: int = 1,
    anchor_day: Optional[int] = None,
) -> str:
    """Advance an ISO `YYYY-MM-DD` calendar date by one recurrence step."""
    d = parse_iso_date(current)
    step = max(1, interval)
    if frequency == "daily":
        return (d + timedelta(days=step)).isoformat()
    if frequency == "weekly":
        return (d + timedelta(weeks=step)).isoformat()
    if frequency == "monthly":
        total_months = (d.year * 12 + (d.month - 1)) + step
        new_year, zero_month = divmod(total_months, 12)
        new_month = zero_month + 1
        target_day = anchor_day if anchor_day is not None else d.day
        last_day = calendar.monthrange(new_year, new_month)[1]
        return date(new_year, new_month, min(target_day, last_day)).isoformat()
    if frequency == "yearly":
        new_year = d.year + step
        target_day = anchor_day if anchor_day is not None else d.day
        last_day = calendar.monthrange(new_year, d.month)[1]
        return date(new_year, d.month, min(target_day, last_day)).isoformat()
    raise ValueError(f"Unsupported recurrence frequency: {frequency}")


def rule_requires_confirmation(rule: RecurringRule) -> bool:
    """Runs wait in the Pending Cart when asked, when the date is flexible, or across currencies."""
    bank_currency = rule.piggy_bank.currency if rule.piggy_bank is not None else None
    foreign = bool(rule.currency) and rule.currency != bank_currency
    return bool(rule.requires_confirmation or rule.flexible_date or foreign)


def process_due_recurring_rules(
    db: Session,
    user_id: int,
    as_of: Optional[str] = None,
) -> List[Transaction]:
    """
    Atomically and idempotently post all due recurring occurrences for `user_id`
    up to `as_of` (defaults to today's local calendar date).
    """
    cutoff = parse_iso_date(as_of).isoformat() if as_of else date.today().isoformat()
    rules = (
        db.query(RecurringRule)
        .filter(
            RecurringRule.user_id == user_id,
            RecurringRule.status == "active",
            RecurringRule.next_run_date <= cutoff,
        )
        .all()
    )
    if not rules:
        return []

    banks_by_id = {
        pb.id: pb
        for pb in db.query(PiggyBank).filter(PiggyBank.user_id == user_id).all()
    }
    created: List[Transaction] = []
    rates = None

    for rule in rules:
        bank = banks_by_id.get(rule.piggy_bank_id)
        if bank is None:
            rule.status = "stopped"
            continue

        anchor_day = parse_iso_date(rule.start_date).day
        iterations = 0
        while (
            rule.status == "active"
            and rule.next_run_date <= cutoff
            and iterations < MAX_CATCHUP_OCCURRENCES
        ):
            if rule.end_date and rule.next_run_date > rule.end_date:
                rule.status = "stopped"
                break

            scheduled = rule.next_run_date
            existing = (
                db.query(RecurringExecution)
                .filter(
                    RecurringExecution.rule_id == rule.id,
                    RecurringExecution.scheduled_date == scheduled,
                )
                .first()
            )
            rule_currency = rule.currency or bank.currency
            foreign = rule_currency != bank.currency
            if existing is None and (foreign or rule_requires_confirmation(rule)):
                # Stage in the Pending Cart: a cross-currency run carries an estimate at today's
                # saved rate; the owner confirms the amount (and, for a flexible-date rule, the
                # real date) before anything reaches the ledger.
                amount_minor = rule.amount_minor
                if foreign:
                    if rates is None:
                        rates = rates_to_ntd(db, user_id)
                    amount_minor = estimate_minor(rule.amount_minor, rule_currency, bank.currency, rates)
                    if amount_minor is None:
                        break  # No rate yet: leave this occurrence due until one is saved.
                pending = PendingTransaction(
                    user_id=user_id,
                    piggy_bank_id=rule.piggy_bank_id,
                    amount_minor=amount_minor,
                    original_amount_minor=rule.amount_minor if foreign else None,
                    original_currency=rule_currency if foreign else None,
                    type=rule.type,
                    category=canonical_category(rule.category),
                    description=rule.description,
                    expected_date=None if rule.flexible_date else scheduled,
                    status="pending",
                )
                db.add(pending)
                db.flush()
                db.add(RecurringExecution(
                    rule_id=rule.id,
                    scheduled_date=scheduled,
                    pending_transaction_id=pending.id,
                ))
                label = rule.description or rule.category or rule.type.title()
                amount_lines = (
                    f"Charged: {rule.amount:.2f} {rule_currency}\n"
                    f"Estimate: {amount_minor / 100:.2f} {bank.currency} (today's saved rate)\n"
                    if foreign else f"Amount: {rule.amount:.2f} {bank.currency}\n"
                )
                date_line = (
                    f"Period starting: {scheduled} (enter the real charge date when you confirm)\n"
                    if rule.flexible_date else f"Date: {scheduled}\n"
                )
                create_notification(
                    db,
                    user_id=user_id,
                    kind="recurring_pending",
                    title=f"Confirm recurring charge: {label}",
                    body=(
                        f"Your recurring schedule for {bank.name} is waiting in your Pending Cart.\n\n"
                        f"{date_line}{amount_lines}\n"
                        f"Confirm it with the {bank.currency} amount your bank actually charged."
                    ),
                    event_key=f"recurring:{rule.id}:{scheduled}",
                )
            elif existing is None:
                tx = Transaction(
                    piggy_bank_id=rule.piggy_bank_id,
                    amount_minor=rule.amount_minor,
                    type=rule.type,
                    category=canonical_category(rule.category),
                    description=rule.description,
                    date=datetime.fromisoformat(f"{scheduled}T00:00:00"),
                    recurring_rule_id=rule.id,
                )
                db.add(tx)
                db.flush()

                execution = RecurringExecution(
                    rule_id=rule.id,
                    scheduled_date=scheduled,
                    transaction_id=tx.id,
                )
                db.add(execution)
                created.append(tx)

                sign = "+" if rule.amount >= 0 else "-"
                label = rule.description or rule.category or rule.type.title()
                create_notification(
                    db,
                    user_id=user_id,
                    kind="recurring_posted",
                    title=f"Recurring entry posted: {label}",
                    body=(
                        f"Your recurring schedule ({rule.frequency}, every {rule.interval}) "
                        f"posted a transaction to {bank.name}.\n\n"
                        f"Date: {scheduled}\n"
                        f"Amount: {sign}{abs(rule.amount):.2f} {bank.currency}\n"
                        f"Category: {tx.category or 'Uncategorized'}\n"
                        f"Description: {tx.description or '-'}"
                    ),
                    event_key=f"recurring:{rule.id}:{scheduled}",
                )

            next_date = advance_date(scheduled, rule.frequency, rule.interval, anchor_day=anchor_day)
            rule.next_run_date = next_date
            if rule.end_date and rule.next_run_date > rule.end_date:
                rule.status = "stopped"
            iterations += 1

    if created or rules:
        db.commit()
    return created
