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
from app.models.planning import MonthlyPlan, PlanAllocation, SavingsGoal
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
    goal_ids: set[int]


def _user_places(db: Session, user: User) -> SavingsPlaces:
    return SavingsPlaces(
        bank_ids={bank_id for (bank_id,) in db.query(PiggyBank.id).filter(PiggyBank.user_id == user.id)},
        goal_ids={goal_id for (goal_id,) in db.query(SavingsGoal.id).filter(SavingsGoal.user_id == user.id)},
    )


def _validate_target_places(payload: MonthlyPlanUpdate, places: SavingsPlaces) -> None:
    for item in payload.allocations:
        if any(bank_id not in places.bank_ids for bank_id in item.piggy_bank_ids):
            raise HTTPException(status_code=422, detail=f"Unknown PiggyBank for '{item.name}'")
        if any(goal_id not in places.goal_ids for goal_id in item.goal_ids):
            raise HTTPException(status_code=422, detail=f"Unknown goal for '{item.name}'")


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
                goal_ids_json=json.dumps(item.goal_ids),
                limit_minor=to_minor_units(item.limit) if item.limit is not None else None,
                sort_order=idx,
            )
        )


def _link_plan_goals(db: Session, plan: MonthlyPlan, user: User) -> None:
    """Give every goal item of an active plan its goal: the one with the item's name, or a new one.

    The item's limit becomes the goal's amount to reach and is then cleared, so the amount is kept in
    one place. Disabling or deleting a plan leaves its goals alone: their money is real.
    """
    if not plan.is_active:
        return
    db.flush()
    goals = db.query(SavingsGoal).filter(SavingsGoal.user_id == user.id).all()
    own_ids = {goal.id for goal in goals}
    linked = {goal_id: item.name for item in plan.allocations for goal_id in json.loads(item.goal_ids_json or "[]")}
    for item in plan.allocations:
        if item.kind != "goal" or item.limit_minor is None:
            continue
        if any(goal_id in own_ids for goal_id in json.loads(item.goal_ids_json or "[]")):
            continue
        name = " ".join(item.name.split())
        goal = next((goal for goal in goals if goal.name.casefold() == name.casefold()), None)
        if goal is None:
            goal = SavingsGoal(user_id=user.id, name=name, currency=user.display_currency, initial_minor=0)
            db.add(goal)
        elif goal.id in linked:
            # Nothing is committed yet, so closing the request's session undoes the save.
            raise HTTPException(
                status_code=422, detail=f"Goal '{goal.name}' is already filled by '{linked[goal.id]}'"
            )
        if goal.currency == user.display_currency:
            goal.target_minor = item.limit_minor
        db.flush()
        goals.append(goal)
        linked[goal.id] = item.name
        item.goal_ids_json = json.dumps([goal.id])
        item.limit_minor = None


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
    # PiggyBanks and goals deleted after the plan was saved simply drop out of a target's list.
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
            goal_ids=[
                goal_id for goal_id in json.loads(item.goal_ids_json or "[]") if goal_id in places.goal_ids
            ],
            limit=from_minor_units(item.limit_minor) if item.limit_minor is not None else None,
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
        income_categories=json.loads(plan.income_categories_json or "[]"),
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
            income_categories_json=json.dumps(payload.income_categories),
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
        plan.income_categories_json = json.dumps(payload.income_categories)
        plan.updated_at = now

    _replace_allocations(db, plan, payload)
    _link_plan_goals(db, plan, current_user)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, _user_places(db, current_user))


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
        income_categories_json=json.dumps(payload.income_categories),
        is_active=payload.is_active,
        updated_at=now,
    )
    db.add(plan)
    db.flush()
    _replace_allocations(db, plan, payload)
    _link_plan_goals(db, plan, current_user)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, _user_places(db, current_user))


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
    plan.income_categories_json = json.dumps(payload.income_categories)
    plan.updated_at = _utc_now_naive()

    _replace_allocations(db, plan, payload)
    _link_plan_goals(db, plan, current_user)
    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, _user_places(db, current_user))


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
    _link_plan_goals(db, plan, current_user)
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
