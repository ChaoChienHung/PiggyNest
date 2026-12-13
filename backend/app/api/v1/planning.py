from datetime import date, datetime, timezone
import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.money import from_minor_units, to_minor_units
from app.db.session import get_db
from app.models.piggy_bank import PiggyBank
from app.models.planning import MonthlyPlan, PlanAllocation
from app.models.user import User
from app.schemas.planning import MonthlyPlanResponse, MonthlyPlanUpdate, PlanAllocationResponse

router = APIRouter()


def _utc_now_naive() -> datetime:
    """UTC timestamp stored as naive datetime to match SQLite DateTime comparisons."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _user_bank_ids(db: Session, user: User) -> set[int]:
    return {bank_id for (bank_id,) in db.query(PiggyBank.id).filter(PiggyBank.user_id == user.id)}


def _serialize_plan(plan: MonthlyPlan, bank_ids: set[int]) -> MonthlyPlanResponse:
    # PiggyBanks deleted after the plan was saved simply drop out of a target's list.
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
                bank_id for bank_id in json.loads(item.piggy_bank_ids_json or "[]") if bank_id in bank_ids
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
        allocations=allocations,
        updated_at=plan.updated_at,
    )


def _current_plan(db: Session, user: User) -> Optional[MonthlyPlan]:
    """The plan the single-plan API serves: the user's oldest plan (schema allows several)."""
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
    """Return the authenticated user's plan, or clean defaults if none is saved."""
    plan = _current_plan(db, current_user)
    if plan is None:
        return MonthlyPlanResponse(
            exists=False,
            name="My Plan",
            period="monthly",
            start_date=date.today().replace(day=1),
            income_mode="actual",
            manual_income=None,
            allocations=[],
            updated_at=None,
        )
    return _serialize_plan(plan, _user_bank_ids(db, current_user))


@router.put("/plan", response_model=MonthlyPlanResponse)
def upsert_monthly_plan(
    payload: MonthlyPlanUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create or replace the authenticated user's allocation plan."""
    bank_ids = _user_bank_ids(db, current_user)
    for item in payload.allocations:
        unknown = [bank_id for bank_id in item.piggy_bank_ids if bank_id not in bank_ids]
        if unknown:
            raise HTTPException(status_code=422, detail=f"Unknown PiggyBank for '{item.name}'")

    now = _utc_now_naive()
    manual_income_minor = (
        to_minor_units(payload.manual_income)
        if payload.manual_income is not None
        else None
    )

    plan = _current_plan(db, current_user)
    if plan is None:
        plan = MonthlyPlan(
            user_id=current_user.id,
            name=payload.name,
            period=payload.period,
            start_date=payload.start_date,
            income_mode=payload.income_mode,
            manual_income_minor=manual_income_minor,
            updated_at=now,
        )
        db.add(plan)
        db.flush()
    else:
        plan.name = payload.name
        plan.period = payload.period
        plan.start_date = payload.start_date
        plan.income_mode = payload.income_mode
        plan.manual_income_minor = manual_income_minor
        plan.updated_at = now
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
                sort_order=idx,
            )
        )

    db.commit()
    db.refresh(plan)
    return _serialize_plan(plan, bank_ids)
