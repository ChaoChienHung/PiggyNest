from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func
from typing import List, Optional

from app.db.session import get_db
from app.models.category import Category
from app.schemas.category import CategoryCreate, CategoryRead, CategoryUpdate, CategoryUsage
from app.api.deps import get_current_user
from app.models.user import User
from app.domain.category_changes import category_usage, move_category
from app.domain.category_names import canonical_category

router = APIRouter()

@router.get("", response_model=List[CategoryRead])
def get_categories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get all categories for the current user"""
    return db.query(Category).filter(Category.user_id == current_user.id).order_by(Category.name.asc()).all()

def _owned(db: Session, category_id: int, user_id: int) -> Category:
    category = db.query(Category).filter(Category.id == category_id, Category.user_id == user_id).first()
    if not category:
        raise HTTPException(status_code=404, detail="Category not found")
    return category


def _require_free_name(db: Session, user_id: int, name: str, except_id: Optional[int] = None) -> None:
    """Entries match a category by name ignoring case, so two names may not differ only by case."""
    query = db.query(Category).filter(func.lower(Category.name) == name.lower(), Category.user_id == user_id)
    if except_id is not None:
        query = query.filter(Category.id != except_id)
    if query.first():
        raise HTTPException(status_code=400, detail="Category already exists")


@router.post("", status_code=201, response_model=CategoryRead)
def add_category(
    payload: CategoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Add a new category"""
    name = canonical_category(payload.name)
    _require_free_name(db, current_user.id, name)
    category = Category(name=name, user_id=current_user.id, counts_in_totals=payload.counts_in_totals)
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@router.get("/{category_id}/usage", response_model=CategoryUsage)
def get_category_usage(
    category_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Count what uses a category, so the user can decide before deleting it."""
    return category_usage(db, current_user.id, _owned(db, category_id, current_user.id).name)


@router.put("/{category_id}", response_model=CategoryRead)
def update_category(
    category_id: int,
    payload: CategoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Rename a category everywhere it is used, or change whether it counts as income and spending.
    """
    category = _owned(db, category_id, current_user.id)
    if payload.new_name is not None:
        new_name = canonical_category(payload.new_name)
        _require_free_name(db, current_user.id, new_name, except_id=category.id)
        if new_name != category.name:
            move_category(db, current_user.id, category.name, new_name)
            category.name = new_name
    if payload.counts_in_totals is not None:
        category.counts_in_totals = payload.counts_in_totals
    db.commit()
    db.refresh(category)
    return category


@router.delete("/{category_id}")
def delete_category(
    category_id: int,
    move_to: Optional[int] = None,
    clear: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Delete a category. One that is in use needs a choice first: ``move_to`` another category's id,
    or ``clear`` to leave its entries without a category. Entries themselves are never deleted.
    """
    category = _owned(db, category_id, current_user.id)
    if move_to is not None and clear:
        raise HTTPException(status_code=400, detail="Choose either move_to or clear")
    if move_to == category.id:
        raise HTTPException(status_code=400, detail="Choose a different category to move to")
    new_name = None if move_to is None else _owned(db, move_to, current_user.id).name
    if new_name is None and not clear and any(category_usage(db, current_user.id, category.name).values()):
        raise HTTPException(
            status_code=409, detail="This category is in use. Move its entries to another category or clear them first.")
    move_category(db, current_user.id, category.name, new_name)
    db.delete(category)
    db.commit()
    return {"success": True}
