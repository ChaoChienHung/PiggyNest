"""Rename a category or move everything that uses it, wherever its name is stored.

Transactions, pending items, recurring schedules, and plans hold a category's name rather than
its id, so they must change together. Amounts, dates, and balances are never touched. The caller
commits. PiggyBank transfers carry system labels, not user categories, and are left alone.
"""
import json
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.pending_transaction import PendingTransaction
from app.models.piggy_bank import PiggyBank
from app.models.planning import MonthlyPlan
from app.models.recurring_rule import RecurringRule
from app.models.transaction import Transaction

# How plans name entries without a category.
UNCATEGORIZED = "Uncategorized"


def _entries(db: Session, user_id: int, name: str):
    """Queries for the user's rows that carry this category name, ignoring case."""
    bank_ids = db.query(PiggyBank.id).filter(PiggyBank.user_id == user_id)
    same = name.lower()
    return (
        db.query(Transaction).filter(
            Transaction.piggy_bank_id.in_(bank_ids), Transaction.type != "transfer",
            func.lower(Transaction.category) == same),
        db.query(PendingTransaction).filter(
            PendingTransaction.user_id == user_id, func.lower(PendingTransaction.category) == same),
        db.query(RecurringRule).filter(
            RecurringRule.user_id == user_id, func.lower(RecurringRule.category) == same),
    )


def _plans(db: Session, user_id: int):
    return db.query(MonthlyPlan).filter(MonthlyPlan.user_id == user_id).all()


def _has(raw: Optional[str], name: str) -> bool:
    return name.casefold() in {item.casefold() for item in json.loads(raw or "[]")}


def category_usage(db: Session, user_id: int, name: str) -> dict:
    transactions, pending, recurring = _entries(db, user_id, name)
    return {
        "transactions": transactions.count(),
        "pending": pending.filter(PendingTransaction.status == "pending").count(),
        "recurring": recurring.count(),
        "plans": sum(
            _has(plan.income_categories_json, name)
            or any(_has(item.categories_json, name) for item in plan.allocations)
            for plan in _plans(db, user_id)
        ),
    }


def _replaced(raw: Optional[str], name: str, new: str, taken: set) -> str:
    """Swap one name in a stored list, dropping it when ``new`` is already in ``taken``."""
    result = []
    for item in json.loads(raw or "[]"):
        if item.casefold() != name.casefold():
            result.append(item)
        elif new.casefold() not in taken:
            result.append(new)
    return json.dumps(result)


def move_category(db: Session, user_id: int, name: str, new: Optional[str]) -> None:
    """Point everything using ``name`` at ``new``; ``None`` leaves entries without a category."""
    for query in _entries(db, user_id, name):
        query.update({"category": new}, synchronize_session=False)

    label = new or UNCATEGORIZED
    for plan in _plans(db, user_id):
        def others(*lists):
            return {item.casefold() for raw in lists for item in json.loads(raw or "[]")
                    if item.casefold() != name.casefold()}

        if _has(plan.income_categories_json, name):
            plan.income_categories_json = _replaced(
                plan.income_categories_json, name, label, others(plan.income_categories_json))
        # A category belongs to at most one cap, so the cap that already has the new name keeps it.
        taken = others(*(item.categories_json for item in plan.allocations))
        for item in plan.allocations:
            if _has(item.categories_json, name):
                item.categories_json = _replaced(item.categories_json, name, label, taken)
    db.flush()
