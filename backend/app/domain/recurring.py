import calendar
from datetime import date, datetime, timedelta
from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.money import from_minor_units
from app.domain.category_names import canonical_category
from app.domain.fx import estimate_minor, rates_to_ntd
from app.models.pending_transaction import PendingTransaction
from app.domain.notifications import create_notification
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution, RecurringRule, RecurringRuleAccount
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


def period_start(value: str, frequency: str) -> str:
    """First day of the month, week (Monday), or year containing `value`; a day is its own period.

    A schedule whose real date varies is staged then, so it waits in Pending for the whole period.
    """
    d = parse_iso_date(value)
    if frequency == "weekly":
        d -= timedelta(days=d.weekday())
    elif frequency == "monthly":
        d = d.replace(day=1)
    elif frequency == "yearly":
        d = d.replace(month=1, day=1)
    return d.isoformat()


def rule_requires_confirmation(rule: RecurringRule) -> bool:
    """Runs wait in the Pending Cart when asked, when the date is flexible, or across currencies."""
    foreign = any(account.piggy_bank.currency != rule.currency for account in rule.accounts)
    return bool(rule.requires_confirmation or rule.flexible_date or foreign)


def release_deleted_bank(db: Session, user_id: int, bank: PiggyBank) -> None:
    """Keep schedules when a PiggyBank they use is deleted; active ones pause until re-assigned."""
    rules = (
        db.query(RecurringRule)
        .join(RecurringRuleAccount)
        .filter(RecurringRule.user_id == user_id, RecurringRuleAccount.piggy_bank_id == bank.id)
        .all()
    )
    for rule in rules:
        rule.accounts = [account for account in rule.accounts if account.piggy_bank_id != bank.id]
        if rule.status != "active":
            continue
        rule.status = "paused"
        label = rule.description or rule.category or rule.type.title()
        create_notification(
            db,
            user_id=user_id,
            kind="recurring_paused",
            title=f"Recurring schedule paused: {label}",
            body=(
                f"{bank.name} was deleted, so this schedule no longer covers its whole amount.\n\n"
                f"Amount: {rule.amount:.2f} {rule.currency}\n"
                f"Next run was: {rule.next_run_date}\n\n"
                "Choose its PiggyBanks in Financial Planning > Recurring, then resume it."
            ),
            event_key=f"recurring_unassigned:{rule.id}:{bank.id}",
        )


def _stage_run(db: Session, rule: RecurringRule, scheduled: str, estimates: List[int]) -> None:
    """Put one run in the Pending Cart, one item per account, for the owner to confirm."""
    lines = []
    for leg, (account, amount_minor) in enumerate(zip(rule.accounts, estimates)):
        bank = account.piggy_bank
        foreign = bank.currency != rule.currency
        pending = PendingTransaction(
            user_id=rule.user_id,
            piggy_bank_id=bank.id,
            amount_minor=amount_minor,
            original_amount_minor=account.amount_minor if foreign else None,
            original_currency=rule.currency if foreign else None,
            type=rule.type,
            category=canonical_category(rule.category),
            description=rule.description,
            expected_date=None if rule.flexible_date else scheduled,
            status="pending",
        )
        db.add(pending)
        db.flush()
        db.add(RecurringExecution(
            rule_id=rule.id, scheduled_date=scheduled, leg=leg, pending_transaction_id=pending.id,
        ))
        line = f"{bank.name}: {from_minor_units(account.amount_minor):.2f} {rule.currency}"
        if foreign:
            line += f" (estimate {from_minor_units(amount_minor):.2f} {bank.currency} at today's saved rate)"
        lines.append(line)
    label = rule.description or rule.category or rule.type.title()
    date_line = (
        f"Period starting: {scheduled} (enter the real date when you confirm)"
        if rule.flexible_date else f"Date: {scheduled}"
    )
    create_notification(
        db,
        user_id=rule.user_id,
        kind="recurring_pending",
        title=f"Confirm recurring entry: {label}",
        body=(
            "A run of your recurring schedule is waiting in your Pending Cart.\n\n"
            f"{date_line}\n" + "\n".join(lines) + "\n\n"
            "Confirm it with the amount your bank actually recorded."
        ),
        event_key=f"recurring:{rule.id}:{scheduled}",
    )


def _post_run(db: Session, rule: RecurringRule, scheduled: str) -> List[Transaction]:
    """Post one run to the ledger, one transaction per account."""
    posted = []
    for leg, account in enumerate(rule.accounts):
        tx = Transaction(
            piggy_bank_id=account.piggy_bank_id,
            amount_minor=account.amount_minor,
            type=rule.type,
            category=canonical_category(rule.category),
            description=rule.description,
            date=datetime.fromisoformat(f"{scheduled}T00:00:00"),
            recurring_rule_id=rule.id,
        )
        db.add(tx)
        db.flush()
        db.add(RecurringExecution(rule_id=rule.id, scheduled_date=scheduled, leg=leg, transaction_id=tx.id))
        posted.append(tx)
    label = rule.description or rule.category or rule.type.title()
    lines = "\n".join(
        f"{account.piggy_bank.name}: {from_minor_units(account.amount_minor):+.2f} {rule.currency}"
        for account in rule.accounts
    )
    create_notification(
        db,
        user_id=rule.user_id,
        kind="recurring_posted",
        title=f"Recurring entry posted: {label}",
        body=(
            f"Your recurring schedule ({rule.frequency}, every {rule.interval}) was posted.\n\n"
            f"Date: {scheduled}\n{lines}\n"
            f"Category: {rule.category or 'Uncategorized'}\n"
            f"Description: {rule.description or '-'}"
        ),
        event_key=f"recurring:{rule.id}:{scheduled}",
    )
    return posted


def process_due_recurring_rules(
    db: Session,
    user_id: int,
    as_of: Optional[str] = None,
) -> List[Transaction]:
    """
    Atomically and idempotently run all due recurring occurrences for `user_id`
    up to `as_of` (defaults to today's local calendar date). Returns the posted transactions.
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

    created: List[Transaction] = []
    rates = None

    for rule in rules:
        if not rule.is_covered:
            rule.status = "paused"
            continue
        confirm = rule_requires_confirmation(rule)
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
            ran = (
                db.query(RecurringExecution.id)
                .filter(
                    RecurringExecution.rule_id == rule.id,
                    RecurringExecution.scheduled_date == scheduled,
                )
                .first()
            )
            if ran is None and confirm:
                if rates is None:
                    rates = rates_to_ntd(db, user_id)
                estimates = [
                    account.amount_minor if account.piggy_bank.currency == rule.currency
                    else estimate_minor(account.amount_minor, rule.currency, account.piggy_bank.currency, rates)
                    for account in rule.accounts
                ]
                if None in estimates:
                    break  # No rate yet: leave the whole run due until one is saved.
                _stage_run(db, rule, scheduled, estimates)
            elif ran is None:
                created.extend(_post_run(db, rule, scheduled))

            rule.next_run_date = advance_date(
                scheduled, rule.frequency, rule.interval, anchor_day=rule.anchor_day
            )
            if rule.end_date and rule.next_run_date > rule.end_date:
                rule.status = "stopped"
            iterations += 1

    db.commit()
    return created
