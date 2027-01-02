from typing import Dict, List, Optional, Sequence, Tuple

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.domain.category_names import canonical_category
from app.core.money import from_minor_units, to_minor_units
from app.domain.balance_share import percent_to_micros
from app.domain.fx import estimate_minor, rates_to_ntd
from app.domain.recurring import (
    advance_date,
    estimated_amounts,
    parse_iso_date,
    period_start,
    process_due_recurring_rules,
    restart,
    rule_requires_confirmation,
    run_now,
)
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution, RecurringRule, RecurringRuleAccount
from app.models.transaction import Transaction
from app.models.user import User
from app.schemas.recurring import (
    RecurringAccountRead,
    RecurringRuleCreate,
    RecurringRuleRead,
    RecurringRuleUpdate,
    RecurringRunRequest,
)

router = APIRouter()


def _validate_transfer_direction(tx_type: str, amount: float) -> None:
    if (tx_type == "transfer_out" and amount >= 0) or (tx_type == "transfer_in" and amount <= 0):
        raise HTTPException(
            status_code=400,
            detail="External transfer direction must match the signed amount",
        )


def _get_user_bank(db: Session, pb_id: int, user_id: int) -> PiggyBank:
    pb = db.query(PiggyBank).filter(PiggyBank.id == pb_id, PiggyBank.user_id == user_id).first()
    if pb is None:
        raise HTTPException(status_code=404, detail="Piggy bank not found or not owned by user")
    return pb


def _set_accounts(
    db: Session, rule: RecurringRule, parts: Sequence[Tuple[int, float]], user_id: int
) -> None:
    """Replace the rule's accounts, checking ownership and that they pay exactly its amount."""
    total = rule.amount_minor
    amounts = [to_minor_units(amount) for _, amount in parts]
    for bank_id, _ in parts:
        _get_user_bank(db, bank_id, user_id)
    if len(parts) > 1 and any(minor == 0 or (minor > 0) != (total > 0) for minor in amounts):
        raise HTTPException(status_code=400, detail="Every PiggyBank's part needs an amount above zero")
    if sum(amounts) != total:
        raise HTTPException(status_code=400, detail="The PiggyBanks' parts must add up to the whole amount")
    existing = {account.piggy_bank_id: account for account in rule.accounts}
    accounts = []
    for order, ((bank_id, _), minor) in enumerate(zip(parts, amounts)):
        account = existing.get(bank_id) or RecurringRuleAccount(piggy_bank_id=bank_id)
        account.amount_minor = minor
        account.sort_order = order
        accounts.append(account)
    rule.accounts = accounts


def _size_by_percent(rule: RecurringRule, balance_percent: float, parts: Sequence[int], currency: str) -> None:
    """Make every run a share of its PiggyBank's balance; the stored amounts stay 0."""
    if len(parts) != 1:
        raise HTTPException(status_code=400, detail="A percentage of the balance needs exactly one PiggyBank")
    if currency != rule.currency:
        raise HTTPException(status_code=400, detail="A percentage of the balance uses the PiggyBank's own currency")
    rule.balance_percent_micros = percent_to_micros(balance_percent)
    rule.amount_minor = 0


def _get_user_rule(db: Session, rule_id: int, user_id: int) -> RecurringRule:
    rule = (
        db.query(RecurringRule)
        .filter(RecurringRule.id == rule_id, RecurringRule.user_id == user_id)
        .first()
    )
    if rule is None:
        raise HTTPException(status_code=404, detail="Recurring rule not found")
    return rule


def execution_counts(db: Session, user_id: int) -> Dict[int, int]:
    """Runs per rule; a run split over PiggyBanks counts once."""
    rows = (
        db.query(RecurringExecution.rule_id, func.count(RecurringExecution.id))
        .join(RecurringRule)
        .filter(RecurringRule.user_id == user_id, RecurringExecution.leg == 0)
        .group_by(RecurringExecution.rule_id)
        .all()
    )
    return {rule_id: count for rule_id, count in rows}


def serialize_rule(db: Session, rule: RecurringRule, execution_count: int = 0, rates=None) -> RecurringRuleRead:
    accounts = []
    amounts = estimated_amounts(db, rule)
    for account, amount_minor in zip(rule.accounts, amounts):
        bank = account.piggy_bank
        estimated = None
        if bank.currency != rule.currency and rates is not None:
            minor = estimate_minor(amount_minor, rule.currency, bank.currency, rates)
            estimated = None if minor is None else from_minor_units(minor)
        accounts.append(RecurringAccountRead(
            piggy_bank_id=bank.id,
            piggy_bank_name=bank.name,
            piggy_bank_currency=bank.currency,
            amount=from_minor_units(amount_minor),
            estimated_amount=estimated,
        ))
    first = accounts[0] if accounts else None
    return RecurringRuleRead(
        id=rule.id,
        accounts=accounts,
        is_covered=rule.is_covered,
        piggy_bank_id=first.piggy_bank_id if first else None,
        piggy_bank_name=first.piggy_bank_name if first else None,
        piggy_bank_currency=first.piggy_bank_currency if first else None,
        amount=rule.amount if rule.balance_percent_micros is None else from_minor_units(sum(amounts)),
        balance_percent=rule.balance_percent,
        currency=rule.currency,
        estimated_amount=first.estimated_amount if first else None,
        requires_confirmation=rule_requires_confirmation(rule),
        flexible_date=bool(rule.flexible_date),
        remind_days=rule.remind_days,
        type=rule.type,
        category=rule.category,
        description=rule.description,
        frequency=rule.frequency,
        interval=rule.interval,
        start_date=rule.start_date,
        next_run_date=rule.next_run_date,
        anchor_day=rule.anchor_day,
        end_date=rule.end_date,
        status=rule.status,
        execution_count=execution_count,
        created_at=rule.created_at,
    )


@router.get("", response_model=List[RecurringRuleRead])
def list_recurring_rules(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Run any due schedules for the user and list all recurring rules."""
    process_due_recurring_rules(db, current_user.id)
    rules = (
        db.query(RecurringRule)
        .filter(RecurringRule.user_id == current_user.id)
        .order_by(RecurringRule.id.desc())
        .all()
    )
    counts = execution_counts(db, current_user.id)
    rates = rates_to_ntd(db, current_user.id)
    return [serialize_rule(db, rule, counts.get(rule.id, 0), rates) for rule in rules]


@router.post("", response_model=RecurringRuleRead)
def create_recurring_rule(
    payload: RecurringRuleCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a recurring transaction schedule and process due occurrences if applicable."""
    parts = (
        [(a.piggy_bank_id, a.amount) for a in payload.accounts]
        if payload.accounts else [(payload.piggy_bank_id, payload.amount or 0)]
    )
    banks = [_get_user_bank(db, bank_id, current_user.id) for bank_id, _ in parts]
    currency = payload.currency or banks[0].currency
    _validate_transfer_direction(
        payload.type, payload.amount if payload.balance_percent is None else payload.balance_percent
    )
    if payload.end_date and payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="End date must be on or after start date")
    if payload.initial_transaction_id is not None and len(parts) > 1:
        raise HTTPException(status_code=400, detail="An initial transaction needs a schedule paid from one PiggyBank")
    if payload.initial_transaction_id is not None and currency != banks[0].currency:
        raise HTTPException(
            status_code=400,
            detail="A cross-currency schedule stages each run in the Pending Cart; create it without an initial transaction",
        )

    initial_tx: Optional[Transaction] = None
    if payload.initial_transaction_id is not None:
        initial_tx = (
            db.query(Transaction)
            .join(PiggyBank)
            .filter(
                Transaction.id == payload.initial_transaction_id,
                PiggyBank.user_id == current_user.id,
            )
            .first()
        )
        if initial_tx is None:
            raise HTTPException(status_code=404, detail="Initial transaction not found")

    first_run = period_start(payload.start_date, payload.frequency) if payload.flexible_date else payload.start_date
    anchor_day = parse_iso_date(first_run).day
    next_run = (
        advance_date(first_run, payload.frequency, payload.interval, anchor_day=anchor_day)
        if initial_tx is not None
        else first_run
    )
    initial_status = "stopped" if (payload.end_date and next_run > payload.end_date) else "active"

    rule = RecurringRule(
        user_id=current_user.id,
        currency=currency,
        requires_confirmation=payload.requires_confirmation or payload.flexible_date,
        flexible_date=payload.flexible_date,
        remind_days=payload.remind_days,
        type=payload.type,
        category=canonical_category(payload.category),
        description=payload.description,
        frequency=payload.frequency,
        interval=payload.interval,
        start_date=payload.start_date,
        next_run_date=next_run,
        anchor_day=anchor_day,
        end_date=payload.end_date,
        status=initial_status,
    )
    if payload.balance_percent is None:
        rule.amount = payload.amount
    else:
        _size_by_percent(rule, payload.balance_percent, [bank.id for bank in banks], banks[0].currency)
    _set_accounts(db, rule, parts, current_user.id)
    db.add(rule)
    db.flush()

    if initial_tx is not None:
        initial_tx.recurring_rule_id = rule.id
        db.add(
            RecurringExecution(
                rule_id=rule.id,
                scheduled_date=payload.start_date,
                transaction_id=initial_tx.id,
            )
        )

    db.commit()
    process_due_recurring_rules(db, current_user.id)
    db.refresh(rule)
    counts = execution_counts(db, current_user.id)
    return serialize_rule(db, rule, counts.get(rule.id, 0), rates_to_ntd(db, current_user.id))


@router.put("/{rule_id}", response_model=RecurringRuleRead)
def update_recurring_rule(
    rule_id: int,
    payload: RecurringRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Edit a recurring schedule or its status. Only future runs change."""
    rule = _get_user_rule(db, rule_id, current_user.id)
    data = payload.model_dump(exclude_unset=True)

    status = data.get("status")
    if status == "archived" and rule.status not in {"stopped", "archived"}:
        raise HTTPException(status_code=409, detail="Stop the schedule before archiving it.")
    if rule.status == "archived" and status not in {None, "archived", "stopped"}:
        raise HTTPException(status_code=409, detail="Archived schedules can only be restored to stopped.")

    restarting = status == "active" and rule.status == "stopped"

    next_type = data.get("type", rule.type)
    percent = data.get("balance_percent")
    if percent is None and data.get("amount") is None:
        next_direction = rule.direction
    else:
        next_direction = data["amount"] if percent is None else percent
    _validate_transfer_direction(next_type, next_direction)

    if data.get("amount") is not None:
        if payload.accounts is None and to_minor_units(data["amount"]) != rule.amount_minor:
            if len(rule.accounts) != 1:
                raise HTTPException(status_code=400, detail="Say how much each PiggyBank pays of the new amount")
            rule.accounts[0].amount_minor = to_minor_units(data["amount"])
        rule.amount = data["amount"]
        rule.balance_percent_micros = None
    if "type" in data and data["type"] is not None:
        rule.type = data["type"]
    if "category" in data:
        rule.category = canonical_category(data["category"])
    if "description" in data:
        rule.description = data["description"]
    if "frequency" in data and data["frequency"] is not None:
        rule.frequency = data["frequency"]
    if "interval" in data and data["interval"] is not None:
        rule.interval = data["interval"]
    if "next_run_date" in data and data["next_run_date"] is not None:
        if data["next_run_date"] != rule.next_run_date:
            rule.next_run_date = data["next_run_date"]
            rule.anchor_day = parse_iso_date(rule.next_run_date).day
    if "end_date" in data:
        rule.end_date = data["end_date"]
    if "status" in data and data["status"] is not None:
        rule.status = data["status"]
    if data.get("currency"):
        rule.currency = data["currency"]
    if percent is not None or (rule.balance_percent_micros is not None and (payload.accounts or data.get("currency"))):
        bank_ids = [part.piggy_bank_id for part in payload.accounts or rule.accounts]
        banks = [_get_user_bank(db, bank_id, current_user.id) for bank_id in bank_ids]
        # The currency follows a newly chosen PiggyBank unless the request names one.
        if banks and not data.get("currency"):
            rule.currency = banks[0].currency
        _size_by_percent(
            rule, rule.balance_percent if percent is None else percent, bank_ids, banks[0].currency if banks else ""
        )
        for account in rule.accounts:
            account.amount_minor = 0
    if payload.accounts is not None:
        _set_accounts(
            db, rule, [(a.piggy_bank_id, a.amount) for a in payload.accounts], current_user.id
        )
    if status == "active" and not rule.is_covered:
        raise HTTPException(status_code=409, detail="Choose PiggyBanks that pay the whole amount before resuming.")
    if data.get("flexible_date") is not None:
        rule.flexible_date = data["flexible_date"]
    if "remind_days" in data:
        rule.remind_days = data["remind_days"]
    if data.get("requires_confirmation") is not None:
        rule.requires_confirmation = data["requires_confirmation"]
    if rule.flexible_date:
        rule.requires_confirmation = True
        rule.next_run_date = period_start(rule.next_run_date, rule.frequency)
        rule.anchor_day = parse_iso_date(rule.next_run_date).day
    if restarting:
        restart(rule)

    if rule.end_date and rule.end_date < rule.start_date:
        raise HTTPException(status_code=400, detail="End date must be on or after start date")

    db.commit()
    db.refresh(rule)
    counts = execution_counts(db, current_user.id)
    return serialize_rule(db, rule, counts.get(rule.id, 0), rates_to_ntd(db, current_user.id))


@router.post("/run-due")
def run_due_recurring_rules(
    payload: Optional[RecurringRunRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Explicitly process all due recurring rules for the authenticated user."""
    as_of = payload.as_of if payload else None
    created = process_due_recurring_rules(db, current_user.id, as_of=as_of)
    return {
        "posted_count": len(created),
        "transaction_ids": [tx.id for tx in created],
    }


@router.post("/{rule_id}/run-now", response_model=RecurringRuleRead)
def run_recurring_rule_now(
    rule_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Record one extra run dated today, in the ledger or the Pending Cart; the schedule keeps its dates."""
    rule = _get_user_rule(db, rule_id, current_user.id)
    if rule.status == "archived":
        raise HTTPException(status_code=409, detail="Restore the schedule before running it.")
    # A run that is already due today must not be recorded a second time.
    process_due_recurring_rules(db, current_user.id)
    try:
        run_now(db, rule)
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    db.commit()
    db.refresh(rule)
    counts = execution_counts(db, current_user.id)
    return serialize_rule(db, rule, counts.get(rule.id, 0), rates_to_ntd(db, current_user.id))


@router.delete("/{rule_id}")
def delete_recurring_rule(
    rule_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a recurring schedule while preserving all historical posted transactions."""
    rule = _get_user_rule(db, rule_id, current_user.id)
    # Detach historical transactions explicitly (SQLite FK SET NULL may be disabled).
    db.query(Transaction).filter(Transaction.recurring_rule_id == rule.id).update(
        {Transaction.recurring_rule_id: None}
    )
    db.delete(rule)
    db.commit()
    return {"success": True}
