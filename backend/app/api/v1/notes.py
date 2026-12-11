from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.session import get_db
from app.models.planning import FinanceNote
from app.models.user import User
from app.schemas.planning import FinanceNoteCreate, FinanceNoteResponse, FinanceNoteUpdate

router = APIRouter()


def _utc_now_naive() -> datetime:
    """UTC timestamp stored as naive datetime to match SQLite DateTime comparisons."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _serialize_note(note: FinanceNote) -> FinanceNoteResponse:
    return FinanceNoteResponse(
        id=note.id,
        title=note.title,
        content=note.content,
        is_pinned=note.is_pinned,
        created_at=note.created_at,
        updated_at=note.updated_at,
    )


@router.get("", response_model=list[FinanceNoteResponse])
def list_notes(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List the authenticated user's finance notes with pinned notes first."""
    notes = (
        db.query(FinanceNote)
        .filter(FinanceNote.user_id == current_user.id)
        .order_by(
            FinanceNote.is_pinned.desc(),
            FinanceNote.updated_at.desc(),
            FinanceNote.id.desc(),
        )
        .all()
    )
    return [_serialize_note(note) for note in notes]


@router.post("", response_model=FinanceNoteResponse, status_code=201)
def create_note(
    payload: FinanceNoteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new finance note owned by the authenticated user."""
    now = _utc_now_naive()
    note = FinanceNote(
        user_id=current_user.id,
        title=payload.title,
        content=payload.content,
        is_pinned=payload.is_pinned,
        created_at=now,
        updated_at=now,
    )
    db.add(note)
    db.commit()
    db.refresh(note)
    return _serialize_note(note)


@router.put("/{note_id}", response_model=FinanceNoteResponse)
def update_note(
    note_id: int,
    payload: FinanceNoteUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update an owned finance note."""
    note = (
        db.query(FinanceNote)
        .filter(FinanceNote.id == note_id, FinanceNote.user_id == current_user.id)
        .first()
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")

    if payload.title is not None:
        note.title = payload.title
    if payload.content is not None:
        note.content = payload.content
    if payload.is_pinned is not None:
        note.is_pinned = payload.is_pinned
    note.updated_at = _utc_now_naive()

    db.commit()
    db.refresh(note)
    return _serialize_note(note)


@router.delete("/{note_id}")
def delete_note(
    note_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete an owned finance note."""
    note = (
        db.query(FinanceNote)
        .filter(FinanceNote.id == note_id, FinanceNote.user_id == current_user.id)
        .first()
    )
    if note is None:
        raise HTTPException(status_code=404, detail="Note not found")

    db.delete(note)
    db.commit()
    return {"success": True}
