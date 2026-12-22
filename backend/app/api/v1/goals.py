"""Goals: money kept for one purpose, across all PiggyBanks. They never create or change transactions."""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.money import from_minor_units, to_minor_units
from app.db.session import get_db
from app.models.planning import GoalChange, SavingsGoal
from app.models.user import User
from app.schemas.goal import GoalChangeResponse, GoalCreate, GoalResponse, GoalUpdate

router = APIRouter()


def _serialize(goal: SavingsGoal) -> GoalResponse:
    return GoalResponse(
        id=goal.id,
        name=goal.name,
        currency=goal.currency,
        target=from_minor_units(goal.target_minor) if goal.target_minor is not None else None,
        amount=from_minor_units(goal.amount_minor),
        changes=[
            GoalChangeResponse(day=change.day, amount=from_minor_units(change.amount_minor))
            for change in goal.changes
        ],
    )


def _get_owned(db: Session, user: User, goal_id: int) -> SavingsGoal:
    goal = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id)
        .first()
    )
    if goal is None:
        raise HTTPException(status_code=404, detail="Goal not found")
    return goal


def _reject_duplicate_name(db: Session, user: User, name: str, exclude_id: Optional[int] = None) -> None:
    for goal in db.query(SavingsGoal).filter(SavingsGoal.user_id == user.id):
        if goal.id != exclude_id and goal.name.casefold() == name.casefold():
            raise HTTPException(status_code=409, detail=f"You already have a goal named '{goal.name}'")


@router.get("", response_model=list[GoalResponse])
def list_goals(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    goals = (
        db.query(SavingsGoal)
        .filter(SavingsGoal.user_id == current_user.id)
        .order_by(SavingsGoal.id)
        .all()
    )
    return [_serialize(goal) for goal in goals]


@router.post("", response_model=GoalResponse, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: GoalCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The first amount is money that was already there, so it is not a change that targets count."""
    _reject_duplicate_name(db, current_user, payload.name)
    goal = SavingsGoal(
        user_id=current_user.id,
        name=payload.name,
        currency=payload.currency,
        initial_minor=to_minor_units(payload.amount),
        target_minor=to_minor_units(payload.target) if payload.target is not None else None,
    )
    db.add(goal)
    db.commit()
    db.refresh(goal)
    return _serialize(goal)


@router.put("/{goal_id}", response_model=GoalResponse)
def update_goal(
    goal_id: int,
    payload: GoalUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Set the name, target, and current amount; an amount difference is recorded on ``day``."""
    goal = _get_owned(db, current_user, goal_id)
    _reject_duplicate_name(db, current_user, payload.name, exclude_id=goal.id)
    goal.name = payload.name
    goal.target_minor = to_minor_units(payload.target) if payload.target is not None else None

    difference = to_minor_units(payload.amount) - goal.amount_minor
    if difference:
        day = payload.day or date.today()
        change = next((item for item in goal.changes if item.day == day), None)
        if change is None:
            goal.changes.append(GoalChange(day=day, amount_minor=difference))
        elif change.amount_minor + difference:
            change.amount_minor += difference
        else:
            goal.changes.remove(change)
    db.commit()
    db.refresh(goal)
    return _serialize(goal)


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    goal_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove the goal only; its money stays where it is, unassigned."""
    db.delete(_get_owned(db, current_user, goal_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
