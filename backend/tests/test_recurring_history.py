from datetime import datetime

import pytest

from app.domain.recurring import process_due_recurring_rules
from app.domain.recurring_history import HistoryError, attach_history
from app.models.piggy_bank import PiggyBank
from app.models.recurring_rule import RecurringExecution
from app.models.transaction import Transaction
from app.models.user import User


def _setup(db):
    user = User(username="hist", email="hist@example.com", hashed_password="h")
    other = User(username="hist2", email="hist2@example.com", hashed_password="h")
    db.add_all([user, other])
    db.flush()
    bank = PiggyBank(user_id=user.id, name="UOB", currency="SGD")
    other_bank = PiggyBank(user_id=other.id, name="Other", currency="SGD")
    db.add_all([bank, other_bank])
    db.flush()
    txs = [Transaction(piggy_bank_id=bank.id, amount_minor=amt, type="expense", category="Rental",
                       date=datetime.fromisoformat(day)) for day, amt in
           [("2026-10-03", -95000), ("2026-11-05", -95000), ("2026-12-05", -100000)]]
    foreign = Transaction(piggy_bank_id=other_bank.id, amount_minor=-1, type="expense",
                          date=datetime(2026, 12, 1))
    db.add_all(txs + [foreign])
    db.flush()
    return user, bank, txs, foreign


def test_attach_history_links_past_runs_without_reposting(db):
    user, bank, txs, _ = _setup(db)
    rule = attach_history(
        db, user_id=user.id, piggy_bank_id=bank.id, amount=-1000, tx_type="expense", category="Rental",
        description="Rental", frequency="monthly", start_date="2026-10-05", next_run_date="2027-01-05",
        transaction_ids=[tx.id for tx in txs],
    )
    db.commit()
    assert {tx.recurring_rule_id for tx in txs} == {rule.id}
    assert [tx.amount_minor for tx in txs] == [-95000, -95000, -100000]
    days = sorted(e.scheduled_date for e in db.query(RecurringExecution).filter_by(rule_id=rule.id))
    assert days == ["2026-10-03", "2026-11-05", "2026-12-05"]

    assert process_due_recurring_rules(db, user.id, as_of="2026-12-31") == []
    posted = process_due_recurring_rules(db, user.id, as_of="2027-02-05")
    assert [(tx.date.date().isoformat(), tx.amount_minor) for tx in posted] == [("2027-01-05", -100000), ("2027-02-05", -100000)]


def test_attach_history_rejects_unsafe_input_and_writes_nothing(db):
    user, bank, txs, foreign = _setup(db)
    base = dict(user_id=user.id, piggy_bank_id=bank.id, amount=-1000, tx_type="expense", category=None,
                description="Rental", frequency="monthly", start_date="2026-10-05", next_run_date="2027-01-05")
    with pytest.raises(HistoryError):
        attach_history(db, **base, transaction_ids=[txs[0].id, foreign.id])  # another user's entry
    with pytest.raises(HistoryError):
        attach_history(db, **{**base, "next_run_date": "2026-12-01"}, transaction_ids=[txs[2].id])
    db.rollback()
    assert all(tx.recurring_rule_id is None for tx in db.query(Transaction).all())


def test_attach_history_foreign_flexible_rule_stages_future_runs(db):
    user, bank, txs, _ = _setup(db)
    from app.models.currency_rate import CurrencyRate
    from app.models.pending_transaction import PendingTransaction
    db.add(CurrencyRate(user_id=user.id, currency="SGD", rate_to_ntd=24))
    rule = attach_history(
        db, user_id=user.id, piggy_bank_id=bank.id, amount=-160, tx_type="expense", category="Software",
        description="Gemini", frequency="monthly", start_date="2026-10-08", next_run_date="2027-01-08",
        transaction_ids=[txs[0].id], currency="NTD", flexible_date=True,
    )
    db.commit()
    assert (rule.currency, rule.requires_confirmation, rule.flexible_date) == ("NTD", True, True)
    assert txs[0].amount_minor == -95000 and txs[0].original_amount_minor is None
    assert process_due_recurring_rules(db, user.id, as_of="2027-01-08") == []
    staged = db.query(PendingTransaction).one()
    assert (staged.amount_minor, staged.original_amount_minor, staged.expected_date) == (-667, -16000, None)
