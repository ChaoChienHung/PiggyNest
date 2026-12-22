from dataclasses import dataclass
from datetime import date, datetime, timezone
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.money import from_minor_units, to_minor_units
from app.db.session import get_db
from app.models.piggy_bank import PiggyBank
from app.models.planning import MonthlyPlan, PlanAllocation, SavingsPocket
from app.models.user import User
from app.schemas.planning import (
    MonthlyPlanCreate,
    MonthlyPlanResponse,
    MonthlyPlanUpdate,
    PlanActiveUpdate,
    PlanAllocationResponse,
)

router = APIRouter()


def _utc_now_naive() -> datetime:
    """UTC timestamp stored as naive datetime to match SQLite DateTime comparisons."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


@dataclass(frozen=True)
class SavingsPlaces:
    """What the user's targets may link to."""

    bank_ids: set[int]
    # Pocket id → the PiggyBank it is part of.
    pocket_banks: dict[int, int]


def _user_places(db: Session, user: User) -> SavingsPlaces:
    return SavingsPlaces(
        bank_ids={bank_id for (bank_id,) in db.query(PiggyBank.id).filter(PiggyBank.user_id == user.id)},
        pocket_banks={
            pocket_id: bank_id
            for pocket_id, bank_id in db.query(SavingsPocket.id, SavingsPocket.piggy_bank_id).filter(
                SavingsPocket.user_id == user.id
            )
        },
    )


def pocket_bank_overlap(items: list[tuple[str, list[int], list[int]]], pocket_banks: dict[int, int]) -> Optional[str]:
    """Name the target whose pocket sits in a PiggyBank that another target counts as a whole."""
    whole_banks = {bank_id for _, bank_ids, _ in items for bank_id in bank_ids}
    for name, _, pocket_ids in items:
        if any(pocket_banks[pocket_id] in whole_banks for pocket_id in pocket_ids):
            return name
    return None


def _validate_target_places(payload: MonthlyPlanUpdate, places: SavingsPlaces) -> None:
    for item in payload.allocations:
        if any(bank_id not in places.bank_ids for bank_id in item.piggy_bank_ids):
            raise HTTPException(status_code=422, detail=f"Unknown PiggyBank for '{item.name}'")
        if any(pocket_id not in places.pocket_banks for pocket_id in item.pocket_ids):
            raise HTTPException(status_code=422, detail=f"Unknown savings pocket for '{item.name}'")
    overlap = pocket_bank_overlap(
        [(item.name, item.piggy_bank_ids, item.pocket_ids) for item in payload.allocations], places.pocket_banks
    )
    if overlap:
        raise HTTPException(
            status_code=422,
            detail=f"'{overlap}' uses a pocket inside a PiggyBank that another target already counts as a whole",
        )


def _deactivate_other_plans(db: Session, user_id: int, exclude_plan_id: Optional[int] = None) -> None:
    """Clear ``is_active`` on any other plan owned by ``user_id`` before activating one."""
    query = db.query(MonthlyPlan).filter(
        MonthlyPlan.user_id == user_id,
        MonthlyPlan.is_active.is_(True),
    )
    if exclude_plan_id is not None:
        query = query.filter(MonthlyPlan.id != exclude_plan_id)
    for other in query.all():
        other.is_active = False
    db.flush()


def _replace_allocations(db: Session, plan: MonthlyPlan, payload: MonthlyPlanUpdate) -> None:
    if plan.allocations:
        plan.allocations.clear()
        db.flush()
    for idx, item in enumerate(payload.allocations):
        plan.allocations.append(
            PlanAllocation(
                plan_id=plan.id,
                name=item.name,
                kind=item.kind,
                period=item.period or payload.period,
                percentage=item.percentage,
                amount_minor=to_minor_units(item.amount) if item.amount is not None else None,
                categories_json=json.dumps(item.categories),
                piggy_bank_ids_json=json.dumps(item.piggy_bank_ids),
                pocket_ids_json=json.dumps(item.pocket_ids),
                sort_order=idx,
            )
        )


def _get_owned_plan(db: Session, user_id: int, plan_id: int) -> MonthlyPlan:
    plan = (
        db.query(MonthlyPlan)
        .filter(MonthlyPlan.id == plan_id, MonthlyPlan.user_id == user_id)
        .first()
    )
    if plan is None:
        raise HTTPException(status_code=404, detail="Plan not found")
    return plan


def _serialize_plan(plan: MonthlyPlan, places: SavingsPlaces) -> MonthlyPlanResponse:
    # PiggyBanks and pockets deleted after the plan was saved simply drop out of a target's list.
    allocations = [
        PlanAllocationResponse(
            id=item.id,
            name=item.name,
            kind=item.kind,  # type: ignore[arg-type]
            period=item.period,  # type: ignore[arg-type]
            percentage=float(item.percentage) if item.percentage is not None else None,
            amount=from_minor_units(item.amount_minor) if item.amount_minor is not None else None,
            categories=json.loads(item.categories_json or "[]"),
            piggy_bank_ids=[
                bank_id for bank_id in json.loads(item.piggy_bank_ids_json or "[]") if bank_id in places.bank_ids
            ],
            pocket_ids=[
                pocket_id for pocket_id in json.loads(item.pocket_ids_json or "[]") if pocket_id in places.pocket_banks
            ],
            sort_order=item.sort_order,
        )
        for item in plan.allocations
    ]
    return MonthlyPlanResponse(
        exists=True,
        id=plan.id,
        name=plan.name,
        period=plan.period,  # type: ignore[arg-type]
        start_date=plan.start_date,
        income_mode=plan.income_mode,  # type: ignore[arg-type]
        manual_income=(
            from_minor_units(plan.manual_income_minor)
            if plan.manual_income_minor is not None
            else None
        ),
        is_active=bool(plan.is_active),
        allocations=allocations,
        updated_at=plan.updated_at,
    )


def _current_plan(db: Session, user: User) -> Optional[MonthlyPlan]:
    """Return the user's active plan, falling back to their oldest plan for legacy callers."""
    active = (
        db.query(MonthlyPlan)
        .filter(MonthlyPlan.user_id == user.id, MonthlyPlan.is_active.is_(True))
        .first()
    )
    if active is not None:
        return active
    return (
        db.query(MonthlyPlan)
        .filter(MonthlyPlan.user_id == user.id)
        .order_by(MonthlyPlan.id)
        .first()
    )


@router.get("/plan", response_model=MonthlyPlanResponse)
def get_monthly_plan(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Return the authenticated user's active (or oldest) plan, or clean defaults if none is saved."""
    plan = _current_plan(db, current_user)
    if plan is None:
        return MonthlyPlanResponse(
            exists=False,
            name="My Plan",
            period="monthly",
            start_date=date.today().replace(day=1),
            income_mode="actual",
            manual_income=None,
            is_active=False,
            allocations=[],
            updated_at=None,
        )
    return _serialize_plan(plan, _user_places(db, current_user))


@router.put("/plan", response_model=MonthlyPlanResponse)
def upsert_monthly_plan(
    payload: MonthlyPlanUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create or replace the authenticated user's current plan."""
    places = _user_places(db, current_user)
    _validate_target_places(payload, places)

    now = _utc_now_naive()
    manual_income_minor = (
        to_minor_units(payload.manual_income)
        if payload.manual_income is not None
        else None
    )

    plan = _current_plan(db, current_user)
    if plan is None:
        make_active = True if payload.is_active is None else payload.is_active
        if make_active:
            _deactivate_other_plans(db, current_user.id)
        plan = MonthlyPlan(
            user_id=current_user.id,
            name=payload.name,
            period=payload.period,
            start_date=payload.start_date,
            income_mode=payload.income_mode,
            manual_income_minor=manual_income_minor,
            is_active=make_active,
            updated_at=now,
        )
        db.add(plan)
        db.flush()
    else:
        if payload.is_active is True:
            _deactivate_other_plans(db, current_user.id, exclude_plan_id=plan.id)
            plan.is_active = True
        elif payload.is_active is False:
            plan.is_active = False
        plan.name = payload.name
        plan.period = payload.period
        plan.start_date = payload.start_date
        plan.income_mode = payload.income_mode
        plan.manual_income_minor = manual_income_minor
        plan.updated_at = now

    _replace_allocations(db, plan, payload)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, places)


@router.get("/plans", response_model=list[MonthlyPlanResponse])
def list_plans(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all saved financial plans owned by the authenticated user."""
    places = _user_places(db, current_user)
    plans = (
        db.query(MonthlyPlan)
        .filter(MonthlyPlan.user_id == current_user.id)
        .order_by(MonthlyPlan.id.asc())
        .all()
    )
    return [_serialize_plan(plan, places) for plan in plans]


@router.post("/plans", response_model=MonthlyPlanResponse, status_code=status.HTTP_201_CREATED)
def create_plan(
    payload: MonthlyPlanCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new saved financial plan, optionally activating it exclusively."""
    places = _user_places(db, current_user)
    _validate_target_places(payload, places)

    if payload.is_active:
        _deactivate_other_plans(db, current_user.id)

    now = _utc_now_naive()
    plan = MonthlyPlan(
        user_id=current_user.id,
        name=payload.name,
        period=payload.period,
        start_date=payload.start_date,
        income_mode=payload.income_mode,
        manual_income_minor=(
            to_minor_units(payload.manual_income)
            if payload.manual_income is not None
            else None
        ),
        is_active=payload.is_active,
        updated_at=now,
    )
    db.add(plan)
    db.flush()
    _replace_allocations(db, plan, payload)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, places)


@router.put("/plans/{plan_id}", response_model=MonthlyPlanResponse)
def update_plan(
    plan_id: int,
    payload: MonthlyPlanUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update a specific saved financial plan owned by the authenticated user."""
    plan = _get_owned_plan(db, current_user.id, plan_id)
    places = _user_places(db, current_user)
    _validate_target_places(payload, places)

    if payload.is_active is True:
        _deactivate_other_plans(db, current_user.id, exclude_plan_id=plan.id)
        plan.is_active = True
    elif payload.is_active is False:
        plan.is_active = False

    plan.name = payload.name
    plan.period = payload.period
    plan.start_date = payload.start_date
    plan.income_mode = payload.income_mode
    plan.manual_income_minor = (
        to_minor_units(payload.manual_income)
        if payload.manual_income is not None
        else None
    )
    plan.updated_at = _utc_now_naive()

    _replace_allocations(db, plan, payload)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, places)


@router.patch("/plans/{plan_id}/active", response_model=MonthlyPlanResponse)
def set_plan_active(
    plan_id: int,
    payload: PlanActiveUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Enable one plan exclusively (deactivating any other) or disable it without deleting."""
    plan = _get_owned_plan(db, current_user.id, plan_id)
    if payload.is_active:
        _deactivate_other_plans(db, current_user.id, exclude_plan_id=plan.id)
        plan.is_active = True
    else:
        plan.is_active = False
    if payload.start_date is not None:
        plan.start_date = payload.start_date
    plan.updated_at = _utc_now_naive()
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, _user_places(db, current_user))


@router.delete("/plans/{plan_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_plan(
    plan_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a saved financial plan and its allocations."""
    plan = _get_owned_plan(db, current_user.id, plan_id)
    db.delete(plan)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
