import calendar
from datetime import date, datetime, timedelta
from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.money import from_minor_units
from app.domain.balance_share import balance_on, share_of_balance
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
                "Choose its PiggyBanks in Ledger Queue > Recurring, then resume it."
            ),
            event_key=f"recurring_unassigned:{rule.id}:{bank.id}",
        )


def _run_amounts(db: Session, rule: RecurringRule, day: Optional[str] = None) -> List[int]:
    """Each account's signed amount for a run on `day` (default today), in the rule's currency."""
    if rule.balance_percent_micros is None:
        return [account.amount_minor for account in rule.accounts]
    return [
        share_of_balance(balance_on(db, account.piggy_bank_id, day), rule.balance_percent_micros)
        for account in rule.accounts
    ]


def estimated_amounts(db: Session, rule: RecurringRule) -> List[int]:
    """What a run today would use; for a fixed rule, its amounts."""
    return _run_amounts(db, rule)


def _percent_note(rule: RecurringRule) -> str:
    return "" if rule.balance_percent is None else f" ({abs(rule.balance_percent):g}% of the balance)"


def _skip_run(db: Session, rule: RecurringRule, scheduled: str) -> None:
    """Record a percentage run with nothing to take a share of, so it is not tried again."""
    db.add(RecurringExecution(rule_id=rule.id, scheduled_date=scheduled, leg=0))
    label = rule.description or rule.category or rule.type.title()
    create_notification(
        db,
        user_id=rule.user_id,
        kind="recurring_skipped",
        title=f"Recurring entry skipped: {label}",
        body=(
            f"Date: {scheduled}\n"
            f"{abs(rule.balance_percent):g}% of {rule.accounts[0].piggy_bank.name}'s balance came to 0.00, "
            "so nothing was recorded. The schedule stays active."
        ),
        event_key=f"recurring:{rule.id}:{scheduled}",
    )


def _stage_run(
    db: Session, rule: RecurringRule, scheduled: str, amounts: List[int], estimates: List[int]
) -> None:
    """Put one run in the Pending Cart, one item per account, for the owner to confirm.

    `amounts` are in the rule's currency, `estimates` in each PiggyBank's.
    """
    lines = []
    for leg, (account, charged_minor, amount_minor) in enumerate(zip(rule.accounts, amounts, estimates)):
        bank = account.piggy_bank
        foreign = bank.currency != rule.currency
        pending = PendingTransaction(
            user_id=rule.user_id,
            piggy_bank_id=bank.id,
            amount_minor=amount_minor,
            original_amount_minor=charged_minor if foreign else None,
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
        line = f"{bank.name}: {from_minor_units(charged_minor):.2f} {rule.currency}{_percent_note(rule)}"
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


def _post_run(db: Session, rule: RecurringRule, scheduled: str, amounts: List[int]) -> List[Transaction]:
    """Post one run to the ledger, one transaction per account."""
    posted = []
    for leg, (account, amount_minor) in enumerate(zip(rule.accounts, amounts)):
        tx = Transaction(
            piggy_bank_id=account.piggy_bank_id,
            amount_minor=amount_minor,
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
        f"{account.piggy_bank.name}: {from_minor_units(amount_minor):+.2f} {rule.currency}{_percent_note(rule)}"
        for account, amount_minor in zip(rule.accounts, amounts)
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


def _estimates(db: Session, rule: RecurringRule, amounts: List[int], rates) -> List[Optional[int]]:
    """Each account's amount in its PiggyBank's currency; None without a saved rate."""
    return [
        amount if account.piggy_bank.currency == rule.currency
        else estimate_minor(amount, rule.currency, account.piggy_bank.currency, rates)
        for account, amount in zip(rule.accounts, amounts)
    ]


def _has_run(db: Session, rule: RecurringRule, day: str) -> bool:
    return db.query(RecurringExecution.id).filter(
        RecurringExecution.rule_id == rule.id, RecurringExecution.scheduled_date == day,
    ).first() is not None


def restart(rule: RecurringRule, today: Optional[str] = None) -> None:
    """Make a stopped schedule active again from today on, without the runs it missed."""
    today = today or date.today().isoformat()
    # A varying date is staged on its period's first day, so the current period still counts.
    earliest = period_start(today, rule.frequency) if rule.flexible_date else today
    while rule.next_run_date < earliest:
        rule.next_run_date = advance_date(
            rule.next_run_date, rule.frequency, rule.interval, anchor_day=rule.anchor_day
        )
    if rule.end_date and rule.end_date < rule.next_run_date:
        rule.end_date = None
    rule.status = "active"


def run_now(db: Session, rule: RecurringRule, today: Optional[str] = None) -> None:
    """Run a schedule once, dated today, whatever its status; its next date does not move.

    Raises ValueError with a reason for the user when it cannot run.
    """
    today = today or date.today().isoformat()
    if not rule.is_covered:
        raise ValueError("Choose PiggyBanks that pay the whole amount first.")
    if _has_run(db, rule, today):
        raise ValueError("This schedule already ran today.")
    amounts = _run_amounts(db, rule, today)
    if not any(amounts):
        raise ValueError("The balance gives an amount of 0.00, so there is nothing to record.")
    if rule_requires_confirmation(rule):
        estimates = _estimates(db, rule, amounts, rates_to_ntd(db, rule.user_id))
        if None in estimates:
            raise ValueError("Save an exchange rate for this currency in Settings first.")
        _stage_run(db, rule, today, amounts, estimates)
    else:
        _post_run(db, rule, today, amounts)


def remind_upcoming(db: Session, user_id: int, today: Optional[str] = None) -> None:
    """Notify the owner once of each active schedule whose next run is within its `remind_days`."""
    day = parse_iso_date(today) if today else date.today()
    rules = (
        db.query(RecurringRule)
        .filter(
            RecurringRule.user_id == user_id,
            RecurringRule.status == "active",
            RecurringRule.remind_days.isnot(None),
            RecurringRule.next_run_date > day.isoformat(),
        )
        .all()
    )
    for rule in rules:
        run_date = rule.next_run_date
        if (parse_iso_date(run_date) - day).days > rule.remind_days or not rule.is_covered:
            continue
        # Claimed in one statement, so two requests at once cannot both announce the run.
        claimed = (
            db.query(RecurringRule)
            .filter(RecurringRule.id == rule.id, RecurringRule.reminded_run_date.is_distinct_from(run_date))
            .update({RecurringRule.reminded_run_date: run_date}, synchronize_session=False)
        )
        if not claimed:
            continue
        lines = "\n".join(
            f"{account.piggy_bank.name}: {from_minor_units(amount_minor):+.2f} {rule.currency}{_percent_note(rule)}"
            for account, amount_minor in zip(rule.accounts, estimated_amounts(db, rule))
        )
        if rule.flexible_date:
            outcome = "It will wait in Pending from that day until you enter its real date."
        elif rule_requires_confirmation(rule):
            outcome = "It will wait in Pending for you to confirm."
        else:
            outcome = "It will be added to the ledger by itself."
        label = rule.description or rule.category or rule.type.title()
        create_notification(
            db,
            user_id=user_id,
            kind="recurring_reminder",
            title=f"Coming up: {label}"[:200],
            body=f"Next run: {run_date}\n{lines}\n\n{outcome}",
            event_key=f"recurring_reminder:{rule.id}:{run_date}",
        )
    db.commit()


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
    remaining = {}
    for rule in rules:
        if rule.is_covered:
            remaining[rule] = MAX_CATCHUP_OCCURRENCES
        else:
            rule.status = "paused"

    while remaining:
        # Oldest date first and fixed amounts before percentages, so a share of the balance
        # counts everything that was due by its date.
        rule = min(remaining, key=lambda r: (r.next_run_date, r.balance_percent_micros is not None, r.id))
        scheduled = rule.next_run_date
        if rule.end_date and scheduled > rule.end_date:
            rule.status = "stopped"
            del remaining[rule]
            continue

        if not _has_run(db, rule, scheduled):
            amounts = _run_amounts(db, rule, scheduled)
            if rule.balance_percent_micros is not None and not any(amounts):
                _skip_run(db, rule, scheduled)
            elif rule_requires_confirmation(rule):
                if rates is None:
                    rates = rates_to_ntd(db, user_id)
                estimates = _estimates(db, rule, amounts, rates)
                if None in estimates:
                    del remaining[rule]  # No rate yet: leave the whole run due until one is saved.
                    continue
                _stage_run(db, rule, scheduled, amounts, estimates)
            else:
                created.extend(_post_run(db, rule, scheduled, amounts))

        rule.next_run_date = advance_date(
            scheduled, rule.frequency, rule.interval, anchor_day=rule.anchor_day
        )
        if rule.end_date and rule.next_run_date > rule.end_date:
            rule.status = "stopped"
        remaining[rule] -= 1
        if rule.status != "active" or rule.next_run_date > cutoff or remaining[rule] <= 0:
            del remaining[rule]

    db.commit()
    return created
