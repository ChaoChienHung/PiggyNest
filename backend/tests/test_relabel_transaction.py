from datetime import datetime

import pytest

from app.models.piggy_bank import PiggyBank
from app.models.transaction import Transaction
from app.models.user import User
from relabel_transaction import relabel


def test_relabel_changes_only_the_owned_description(db):
    owner = User(username="rl", email="rl@example.com", hashed_password="h")
    other = User(username="rl2", email="rl2@example.com", hashed_password="h")
    db.add_all([owner, other])
    db.flush()
    bank = PiggyBank(user_id=owner.id, name="Cash", currency="SGD")
    db.add(bank)
    db.flush()
    tx = Transaction(piggy_bank_id=bank.id, amount_minor=-90000, type="expense", category="Others",
                     description="Rental", date=datetime(2025, 8, 5))
    db.add(tx)
    db.flush()

    with pytest.raises(ValueError):
        relabel(db, other.id, tx.id, "Rental agent fee")
    with pytest.raises(ValueError):
        relabel(db, owner.id, tx.id, "   ")
    assert relabel(db, owner.id, tx.id, " Rental agent fee ") == ("Rental", "Rental agent fee")
    db.commit()
    db.refresh(tx)
    assert (tx.description, tx.amount_minor, tx.category, tx.type, tx.date) == (
        "Rental agent fee", -90000, "Others", "expense", datetime(2025, 8, 5))
