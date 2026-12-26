from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.repositories.piggy_bank_repo import PiggyBankRepository
from app.domain.piggy_banks import create_piggy_bank, list_piggy_banks
from app.schemas.piggy_bank import PiggyBankCreate, PiggyBankPinUpdate, PiggyBankRead
from app.api.deps import get_current_user
from app.models.user import User
from app.models.transaction import Transaction
from app.models.piggy_bank import PiggyBank
from app.models.pending_transaction import PendingTransaction
from app.models.recurring_rule import RecurringExecution
from app.domain.recurring import process_due_recurring_rules, release_deleted_bank
from app.domain.transfer_links import legacy_transfer_pairs

router = APIRouter()

@router.post("", response_model=PiggyBankRead)
def create(
    payload: PiggyBankCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Create a new PiggyBank account for the currently authenticated user.
    """
    repo = PiggyBankRepository(db)
    try:
        return create_piggy_bank(
            user_id=current_user.id,
            name=payload.name,
            currency=payload.currency,
            repo=repo,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("", response_model=list[PiggyBankRead])
def list_all(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Fetch all PiggyBank accounts owned by the currently authenticated user.
    Pinned PiggyBanks appear first.
    """
    repo = PiggyBankRepository(db)
    process_due_recurring_rules(db, current_user.id)
    return list_piggy_banks(current_user.id, repo)


@router.put("/{pb_id}/pin", response_model=PiggyBankRead)
def set_piggy_bank_pin(
    pb_id: int,
    payload: PiggyBankPinUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Pin or unpin a PiggyBank owned by the authenticated user."""
    repo = PiggyBankRepository(db)
    pb = repo.get_by_id(current_user.id, pb_id)
    if not pb:
        raise HTTPException(status_code=404, detail="Piggy bank not found")
    return repo.set_pinned(pb, payload.is_pinned)

@router.delete("/{pb_id}")
def delete_piggy_bank_api(
    pb_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Delete a specific PiggyBank account, cascading deletion to all its transactions.
    """
    repo = PiggyBankRepository(db)
    pb = repo.get_by_id(current_user.id, pb_id)
    if not pb:
        raise HTTPException(status_code=404, detail="Piggy bank not found")
    banks = db.query(PiggyBank).filter(PiggyBank.user_id == current_user.id).all()
    transactions = db.query(Transaction).filter(
        Transaction.piggy_bank_id.in_([bank.id for bank in banks])
    ).all()
    pairs = legacy_transfer_pairs(transactions, banks)
    if any(tx.piggy_bank_id == pb_id and tx.type == "transfer"
           and not tx.transfer_group_id and tx.id not in pairs for tx in transactions):
        raise HTTPException(status_code=409, detail="Piggy bank contains a legacy transfer without a unique pair; repair its transaction ID before deleting")
    # Remove the complete logical transfer when either bank is deleted.
    groups = [group for (group,) in db.query(Transaction.transfer_group_id).filter(
        Transaction.piggy_bank_id == pb_id,
        Transaction.transfer_group_id.isnot(None),
    ).distinct()]
    if groups:
        linked = db.query(Transaction).filter(
            Transaction.transfer_group_id.in_(groups),
            Transaction.piggy_bank_id.in_(
                db.query(PiggyBank.id).filter(PiggyBank.user_id == current_user.id)
            ),
        ).all()
        for leg in linked:
            db.delete(leg)
    for tx in transactions:
        if tx.piggy_bank_id == pb_id and tx.id in pairs:
            counterpart = db.get(Transaction, pairs[tx.id])
            if counterpart is not None:
                db.delete(counterpart)
    # Schedules outlive the PiggyBank; clear run links explicitly (SQLite FK SET NULL may be off).
    release_deleted_bank(db, current_user.id, pb)
    for column, model in (
        (RecurringExecution.transaction_id, Transaction),
        (RecurringExecution.pending_transaction_id, PendingTransaction),
    ):
        db.query(RecurringExecution).filter(
            column.in_(db.query(model.id).filter(model.piggy_bank_id == pb_id))
        ).update({column: None}, synchronize_session=False)
    db.query(PendingTransaction).filter(PendingTransaction.piggy_bank_id == pb_id).delete()
    repo.delete(pb)
    return {"success": True}
