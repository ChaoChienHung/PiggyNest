"""Savings pockets: named shares of a PiggyBank's balance. They never create or change transactions."""
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.money import from_minor_units, to_minor_units
from app.db.session import get_db
from app.models.piggy_bank import PiggyBank
from app.models.planning import PocketChange, SavingsPocket
from app.models.user import User
from app.schemas.pocket import PocketChangeResponse, PocketCreate, PocketResponse, PocketUpdate

router = APIRouter()


def _serialize(pocket: SavingsPocket) -> PocketResponse:
    return PocketResponse(
        id=pocket.id,
        piggy_bank_id=pocket.piggy_bank_id,
        name=pocket.name,
        goal=from_minor_units(pocket.goal_minor) if pocket.goal_minor is not None else None,
        amount=from_minor_units(pocket.amount_minor),
        changes=[
            PocketChangeResponse(day=change.day, amount=from_minor_units(change.amount_minor))
            for change in pocket.changes
        ],
    )


def _get_owned(db: Session, user: User, pocket_id: int) -> SavingsPocket:
    pocket = (
        db.query(SavingsPocket)
        .filter(SavingsPocket.id == pocket_id, SavingsPocket.user_id == user.id)
        .first()
    )
    if pocket is None:
        raise HTTPException(status_code=404, detail="Savings pocket not found")
    return pocket


def _reject_duplicate_name(db: Session, bank_id: int, name: str, exclude_id: Optional[int] = None) -> None:
    for pocket in db.query(SavingsPocket).filter(SavingsPocket.piggy_bank_id == bank_id):
        if pocket.id != exclude_id and pocket.name.casefold() == name.casefold():
            raise HTTPException(status_code=409, detail=f"This PiggyBank already has a pocket named '{pocket.name}'")


@router.get("", response_model=list[PocketResponse])
def list_pockets(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    pockets = (
        db.query(SavingsPocket)
        .filter(SavingsPocket.user_id == current_user.id)
        .order_by(SavingsPocket.piggy_bank_id, SavingsPocket.id)
        .all()
    )
    return [_serialize(pocket) for pocket in pockets]


@router.post("", response_model=PocketResponse, status_code=status.HTTP_201_CREATED)
def create_pocket(
    payload: PocketCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """The first amount is money that was already there, so it is not a change that targets count."""
    bank = (
        db.query(PiggyBank)
        .filter(PiggyBank.id == payload.piggy_bank_id, PiggyBank.user_id == current_user.id)
        .first()
    )
    if bank is None:
        raise HTTPException(status_code=404, detail="Piggy bank not found")
    _reject_duplicate_name(db, bank.id, payload.name)
    pocket = SavingsPocket(
        user_id=current_user.id,
        piggy_bank_id=bank.id,
        name=payload.name,
        initial_minor=to_minor_units(payload.amount),
        goal_minor=to_minor_units(payload.goal) if payload.goal is not None else None,
    )
    db.add(pocket)
    db.commit()
    db.refresh(pocket)
    return _serialize(pocket)


@router.put("/{pocket_id}", response_model=PocketResponse)
def update_pocket(
    pocket_id: int,
    payload: PocketUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Set the name, goal, and current amount; an amount difference is recorded on ``day``."""
    pocket = _get_owned(db, current_user, pocket_id)
    _reject_duplicate_name(db, pocket.piggy_bank_id, payload.name, exclude_id=pocket.id)
    pocket.name = payload.name
    pocket.goal_minor = to_minor_units(payload.goal) if payload.goal is not None else None

    difference = to_minor_units(payload.amount) - pocket.amount_minor
    if difference:
        day = payload.day or date.today()
        change = next((item for item in pocket.changes if item.day == day), None)
        if change is None:
            pocket.changes.append(PocketChange(day=day, amount_minor=difference))
        elif change.amount_minor + difference:
            change.amount_minor += difference
        else:
            pocket.changes.remove(change)
    db.commit()
    db.refresh(pocket)
    return _serialize(pocket)


@router.delete("/{pocket_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_pocket(
    pocket_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove the pocket only; its money stays in the PiggyBank as unassigned."""
    db.delete(_get_owned(db, current_user, pocket_id))
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
