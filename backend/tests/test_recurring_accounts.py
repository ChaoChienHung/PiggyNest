"""Recurring plans: split accounts, editing, first-of-period staging, and merging."""
from datetime import date, timedelta

import pytest
from alembic import command
from sqlalchemy import create_engine, inspect, text

from app.db.migrations import _build_alembic_config, run_migrations
from app.domain.recurring import period_start, restart
from app.domain.recurring_history import HistoryError, merge_schedules
from app.models.recurring_rule import RecurringExecution, RecurringRule
from app.models.user import User


def _login(client, name):
    email = f"{name}@example.com"
    client.post("/api/v1/auth/register", json={"username": name, "email": email, "password": "password123"})
    token = client.post("/api/v1/auth/login", data={"username": email, "password": "password123"}).json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def _bank(client, headers, name, currency="SGD"):
    return client.post("/api/v1/piggy-banks", headers=headers, json={"name": name, "currency": currency}).json()["id"]


def _entries(client, headers, bank_id):
    return client.get(f"/api/v1/piggy-banks/{bank_id}/transactions", headers=headers).json()


def _run(client, headers, as_of):
    return client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": as_of}).json()


def _pending(client, headers):
    return client.get("/api/v1/pending-transactions", headers=headers).json()


@pytest.fixture
def rent(client):
    headers = _login(client, "rent_owner")
    uob, cash = _bank(client, headers, "UOB"), _bank(client, headers, "Cash")

    def create(**extra):
        payload = {
            "amount": -1000, "type": "expense", "category": "Rental", "description": "Rental",
            "frequency": "monthly", "start_date": "2099-01-05",
            "accounts": [{"piggy_bank_id": uob, "amount": -600}, {"piggy_bank_id": cash, "amount": -400}],
            **extra,
        }
        return client.post("/api/v1/recurring", headers=headers, json=payload)

    return headers, uob, cash, create


@pytest.mark.parametrize("tx_type", ["expense", "transfer_out"])
def test_split_run_posts_one_entry_per_account_once(client, rent, tx_type):
    headers, uob, cash, create = rent
    rule = create(type=tx_type).json()
    assert [(a["piggy_bank_id"], a["amount"]) for a in rule["accounts"]] == [(uob, -600), (cash, -400)]

    assert _run(client, headers, "2099-01-31")["posted_count"] == 2
    assert _run(client, headers, "2099-01-31")["posted_count"] == 0
    for bank_id, amount in ((uob, -600), (cash, -400)):
        entry, = _entries(client, headers, bank_id)
        assert (entry["amount"], entry["type"], entry["recurring_rule_id"]) == (amount, tx_type, rule["id"])
        # Separate entries, never a PiggyBank transfer.
        assert entry["transaction_id"] == f"entry:{entry['id']}"
    listed, = client.get("/api/v1/recurring", headers=headers).json()
    assert listed["execution_count"] == 1


def test_accounts_must_be_owned_distinct_and_add_up(client, rent):
    headers, uob, cash, create = rent
    stranger = _bank(client, _login(client, "stranger"), "Theirs")

    def accounts(*parts):
        return create(accounts=[{"piggy_bank_id": b, "amount": a} for b, a in parts]).status_code

    assert accounts((uob, -600), (cash, -300)) == 400
    assert accounts((uob, -1100), (cash, 100)) == 400
    assert accounts((uob, -1000), (cash, 0)) == 400
    assert accounts((uob, -500), (uob, -500)) == 422
    assert accounts((uob, -500), (stranger, -500)) == 404
    assert accounts() == 422
    assert create(piggy_bank_id=uob).status_code == 422
    assert client.get("/api/v1/recurring", headers=headers).json() == []


def test_editing_accounts_changes_only_future_runs(client, rent):
    headers, uob, cash, create = rent
    path = f"/api/v1/recurring/{create().json()['id']}"
    _run(client, headers, "2099-01-31")

    # A new amount for a split schedule must say who pays it.
    assert client.put(path, headers=headers, json={"amount": -1100}).status_code == 400
    moved = client.put(path, headers=headers, json={
        "amount": -1100, "accounts": [{"piggy_bank_id": cash, "amount": -1100}],
    })
    assert moved.status_code == 200, moved.text
    # With one account the amount alone is enough.
    assert client.put(path, headers=headers, json={"amount": -1200}).json()["accounts"][0]["amount"] == -1200

    _run(client, headers, "2099-02-28")
    assert [e["amount"] for e in _entries(client, headers, uob)] == [-600]
    assert sorted(e["amount"] for e in _entries(client, headers, cash)) == [-1200, -400]


def test_new_day_is_kept_and_moving_back_never_reposts(client, rent):
    headers, uob, cash, create = rent
    path = f"/api/v1/recurring/{create().json()['id']}"
    _run(client, headers, "2099-01-31")
    client.put(path, headers=headers, json={"next_run_date": "2099-02-20"})
    _run(client, headers, "2099-03-31")
    assert sorted(e["date"][:10] for e in _entries(client, headers, uob)) == ["2099-01-05", "2099-02-20", "2099-03-20"]

    # Pointing the schedule at a date that already ran, now with one account, posts nothing for it.
    client.put(path, headers=headers, json={
        "next_run_date": "2099-03-20", "accounts": [{"piggy_bank_id": cash, "amount": -1000}],
    })
    assert _run(client, headers, "2099-03-31")["posted_count"] == 0


def test_split_across_currencies_stages_every_part(client, rent):
    headers, uob, _, create = rent
    taiwan = _bank(client, headers, "Taiwan", "NTD")
    created = create(accounts=[{"piggy_bank_id": uob, "amount": -600}, {"piggy_bank_id": taiwan, "amount": -400}])
    assert created.json()["requires_confirmation"] is True
    assert _run(client, headers, "2099-01-31")["posted_count"] == 0
    items = {item["piggy_bank_id"]: item for item in _pending(client, headers)}
    assert (items[uob]["amount"], items[uob]["original_amount"]) == (-600, None)
    assert (items[taiwan]["amount"], items[taiwan]["original_amount"], items[taiwan]["original_currency"]) == (-9600, -400, "SGD")

    # Each part is confirmed on its own.
    done = client.post(f"/api/v1/pending-transactions/{items[taiwan]['id']}/confirm", headers=headers,
                       json={"amount": -9700, "date": "2099-01-06T00:00:00"}).json()
    assert (done["amount"], done["original_amount"]) == (-9700, -400)
    assert [item["id"] for item in _pending(client, headers)] == [items[uob]["id"]]


def test_confirming_from_another_piggybank(client, rent):
    headers, uob, cash, create = rent
    taiwan = _bank(client, headers, "Taiwan", "NTD")
    rule = create(requires_confirmation=True).json()
    _run(client, headers, "2099-01-31")
    first, second = sorted(_pending(client, headers), key=lambda item: item["amount"])

    same = client.post(f"/api/v1/pending-transactions/{second['id']}/confirm", headers=headers, json={"piggy_bank_id": uob})
    assert (same.json()["piggy_bank_id"], same.json()["amount"]) == (uob, -400)

    path = f"/api/v1/pending-transactions/{first['id']}/confirm"
    assert client.post(path, headers=headers, json={"piggy_bank_id": taiwan}).status_code == 400
    other = client.post(path, headers=headers, json={"piggy_bank_id": taiwan, "amount": -14500}).json()
    assert (other["amount"], other["original_amount"], other["original_currency"]) == (-14500, -600, "SGD")
    assert other["recurring_rule_id"] == rule["id"]


def test_deleting_a_piggybank_pauses_its_schedules_and_keeps_history(client, rent):
    headers, uob, cash, create = rent
    path = f"/api/v1/recurring/{create().json()['id']}"
    _run(client, headers, "2099-01-31")
    assert client.delete(f"/api/v1/piggy-banks/{cash}", headers=headers).status_code == 200

    rule, = client.get("/api/v1/recurring", headers=headers).json()
    assert (rule["status"], rule["is_covered"], rule["amount"], rule["execution_count"]) == ("paused", False, -1000, 1)
    assert [a["piggy_bank_id"] for a in rule["accounts"]] == [uob]
    assert _entries(client, headers, uob)[0]["recurring_rule_id"] == rule["id"]
    titles = [n["title"] for n in client.get("/api/v1/notifications", headers=headers).json()["items"]]
    assert "Recurring schedule paused: Rental" in titles

    assert client.put(path, headers=headers, json={"status": "active"}).status_code == 409
    fixed = client.put(path, headers=headers, json={
        "status": "active", "accounts": [{"piggy_bank_id": uob, "amount": -1000}],
    })
    assert fixed.json()["status"] == "active"

    # Losing the only account keeps the schedule too.
    client.delete(f"/api/v1/piggy-banks/{uob}", headers=headers)
    rule, = client.get("/api/v1/recurring", headers=headers).json()
    assert (rule["accounts"], rule["piggy_bank_id"], rule["status"]) == ([], None, "paused")


def test_period_start():
    assert period_start("2026-12-26", "monthly") == "2026-12-01"
    assert period_start("2026-12-26", "weekly") == "2026-12-21"  # Monday
    assert period_start("2026-12-26", "yearly") == "2026-01-01"
    assert period_start("2026-12-26", "daily") == "2026-12-26"


def test_varying_date_is_staged_on_the_first_day_of_each_period(client, rent):
    headers, uob, cash, create = rent
    rule = create(flexible_date=True, start_date="2099-01-17").json()
    assert rule["next_run_date"] == "2099-01-01"
    _run(client, headers, "2099-02-01")
    runs = {(item["recurring_scheduled_date"], item["expected_date"]) for item in _pending(client, headers)}
    assert runs == {("2099-01-01", None), ("2099-02-01", None)}

    # Turning it on later moves the next run to the start of its own period.
    path = f"/api/v1/recurring/{create(start_date='2099-05-05').json()['id']}"
    edited = client.put(path, headers=headers, json={"flexible_date": True}).json()
    assert (edited["next_run_date"], edited["anchor_day"]) == ("2099-05-01", 1)


def test_merge_moves_history_and_refuses_unsafe_merges(client, db, rent):
    headers, uob, cash, create = rent
    old = create(accounts=[{"piggy_bank_id": cash, "amount": -1000}], end_date="2099-02-28").json()["id"]
    _run(client, headers, "2099-02-28")
    keep = create(accounts=[{"piggy_bank_id": uob, "amount": -1000}], start_date="2099-03-07").json()["id"]
    _run(client, headers, "2099-03-31")
    user_id = db.query(User.id).filter(User.email == "rent_owner@example.com").scalar()
    other_id = db.query(User.id).filter(User.email != "rent_owner@example.com").scalar() or user_id + 999

    with pytest.raises(HistoryError):
        merge_schedules(db, user_id=other_id, keep_id=keep, merge_id=old)
    with pytest.raises(HistoryError):
        merge_schedules(db, user_id=user_id, keep_id=old, merge_id=keep)  # still active
    assert merge_schedules(db, user_id=user_id, keep_id=keep, merge_id=old) == 2
    db.commit()

    rule, = client.get("/api/v1/recurring", headers=headers).json()
    assert (rule["id"], rule["execution_count"], rule["start_date"], rule["next_run_date"]) == (keep, 3, "2099-01-05", "2099-04-07")
    assert {e["recurring_rule_id"] for e in _entries(client, headers, cash)} == {keep}
    assert db.query(RecurringExecution).filter(RecurringExecution.rule_id == old).count() == 0
    assert db.get(RecurringRule, old) is None
    _run(client, headers, "2099-05-31")
    assert sorted(e["date"][:10] for e in _entries(client, headers, uob)) == ["2099-03-07", "2099-04-07", "2099-05-07"]


def test_migration_0015_keeps_schedules_and_round_trips(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'm15.db'}")
    run_migrations(engine)
    cfg = _build_alembic_config(engine)

    def migrate(step, revision):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            step(cfg, revision)

    migrate(command.downgrade, "0014_plan_income_categories")
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'u', 'u@example.com', 'x')"))
        conn.execute(text("INSERT INTO piggy_banks (id, user_id, name, currency) VALUES (1, 1, 'UOB', 'SGD')"))
        conn.execute(text(
            "INSERT INTO recurring_rules (id, user_id, piggy_bank_id, amount_minor, currency, start_date, next_run_date, flexible_date) VALUES "
            "(1, 1, 1, -100000, NULL, '2026-01-31', '2026-02-28', 0), (2, 1, 1, -16000, 'NTD', '2026-10-08', '2027-01-08', 1)"
        ))
        conn.execute(text("INSERT INTO recurring_executions (rule_id, scheduled_date) VALUES (1, '2026-01-31')"))

    migrate(command.upgrade, "head")
    with engine.connect() as conn:
        rules = conn.execute(text("SELECT id, currency, anchor_day, next_run_date FROM recurring_rules ORDER BY id")).all()
        accounts = conn.execute(text("SELECT rule_id, piggy_bank_id, amount_minor FROM recurring_rule_accounts ORDER BY rule_id")).all()
        runs = conn.execute(text("SELECT rule_id, scheduled_date, leg FROM recurring_executions")).all()
    assert [tuple(r) for r in rules] == [(1, "SGD", 31, "2026-02-28"), (2, "NTD", 1, "2027-01-01")]
    assert [tuple(r) for r in accounts] == [(1, 1, -100000), (2, 1, -16000)]
    assert [tuple(r) for r in runs] == [(1, "2026-01-31", 0)]

    migrate(command.downgrade, "0014_plan_income_categories")
    with engine.connect() as conn:
        rules = conn.execute(text("SELECT id, piggy_bank_id, currency FROM recurring_rules ORDER BY id")).all()
    assert [tuple(r) for r in rules] == [(1, 1, None), (2, 1, "NTD")]
    assert "recurring_rule_accounts" not in inspect(engine).get_table_names()

    migrate(command.upgrade, "head")
    with engine.begin() as conn:
        conn.execute(text("DELETE FROM recurring_rule_accounts WHERE rule_id = 1"))
    with pytest.raises(RuntimeError):
        migrate(command.downgrade, "0014_plan_income_categories")
    engine.dispose()


def _status(client, headers, rule_id, status):
    return client.put(f"/api/v1/recurring/{rule_id}", headers=headers, json={"status": status})


def test_restart_skips_missed_runs_and_an_old_end_date(client, db, rent):
    headers, uob, _, create = rent
    rule = create(frequency="daily", start_date="2020-01-31", end_date="2020-02-01").json()
    assert (rule["status"], rule["execution_count"]) == ("stopped", 2)
    restarted = _status(client, headers, rule["id"], "active").json()
    today = date.today().isoformat()
    assert (restarted["status"], restarted["next_run_date"], restarted["end_date"]) == ("active", today, None)
    listed, = client.get("/api/v1/recurring", headers=headers).json()
    assert listed["execution_count"] == 3  # Today's run only, none of the missed years.
    assert len(_entries(client, headers, uob)) == 3

    monthly = RecurringRule(frequency="monthly", interval=1, next_run_date="2026-01-31", anchor_day=31, flexible_date=False)
    restart(monthly, "2026-04-15")
    assert monthly.next_run_date == "2026-04-30"
    varying = RecurringRule(frequency="monthly", interval=1, next_run_date="2026-01-01", anchor_day=1, flexible_date=True)
    restart(varying, "2026-04-15")
    assert varying.next_run_date == "2026-04-01"


@pytest.mark.parametrize("status", ["active", "paused", "stopped"])
@pytest.mark.parametrize("tx_type", ["expense", "transfer_out"])
def test_run_now_posts_once_today_and_keeps_the_schedule(client, rent, status, tx_type):
    headers, uob, cash, create = rent
    rule = create(type=tx_type).json()
    _status(client, headers, rule["id"], status)
    url = f"/api/v1/recurring/{rule['id']}/run-now"
    ran = client.post(url, headers=headers).json()
    assert (ran["status"], ran["next_run_date"], ran["execution_count"]) == (status, "2099-01-05", 1)
    for bank_id, amount in ((uob, -600), (cash, -400)):
        entry, = _entries(client, headers, bank_id)
        assert (entry["amount"], entry["type"], entry["date"][:10], entry["recurring_rule_id"]) == (
            amount, tx_type, date.today().isoformat(), rule["id"])
    assert client.post(url, headers=headers).status_code == 409
    assert len(_entries(client, headers, uob)) == 1


def test_run_now_stages_when_confirmation_is_needed_and_is_guarded(client, rent):
    headers, uob, _, create = rent
    rule = create(requires_confirmation=True).json()
    url = f"/api/v1/recurring/{rule['id']}/run-now"
    assert client.post(url, headers=_login(client, "run_now_other")).status_code == 404
    assert client.post(url, headers=headers).status_code == 200
    assert (len(_pending(client, headers)), _entries(client, headers, uob)) == (2, [])
    _status(client, headers, rule["id"], "stopped")
    _status(client, headers, rule["id"], "archived")
    assert client.post(url, headers=headers).status_code == 409

    empty = client.post("/api/v1/recurring", headers=headers, json={
        "piggy_bank_id": uob, "balance_percent": 1, "type": "income", "start_date": "2099-01-31"}).json()
    nothing = client.post(f"/api/v1/recurring/{empty['id']}/run-now", headers=headers)
    assert nothing.status_code == 409 and "0.00" in nothing.json()["detail"]


@pytest.mark.parametrize("tx_type", ["expense", "transfer_out"])
def test_reminder_comes_once_within_its_days_and_stays_cleared(client, rent, tx_type):
    headers, uob, _, create = rent
    soon = lambda days: (date.today() + timedelta(days=days)).isoformat()
    reminders = lambda: [n for n in client.get("/api/v1/notifications", headers=headers).json()["items"]
                         if n["kind"] == "recurring_reminder"]
    assert create(type=tx_type, start_date=soon(3)).json()["remind_days"] is None
    rule = create(type=tx_type, start_date=soon(4), remind_days=3).json()
    url = f"/api/v1/recurring/{rule['id']}"
    assert reminders() == []

    client.put(url, headers=headers, json={"remind_days": 4})
    note, = reminders()
    assert note["title"] == "Coming up: Rental" and soon(4) in note["body"] and "UOB: -600.00 SGD" in note["body"]
    assert len(reminders()) == 1
    client.delete(f"/api/v1/notifications?up_to={note['id']}", headers=headers)
    assert reminders() == []

    # Another date is another run; a paused schedule or one without a reminder stays quiet.
    client.put(url, headers=headers, json={"next_run_date": soon(2), "status": "paused"})
    assert reminders() == []
    client.put(url, headers=headers, json={"status": "active", "remind_days": None})
    assert reminders() == []
    client.put(url, headers=headers, json={"remind_days": 2})
    assert len(reminders()) == 1
    assert client.get("/api/v1/notifications", headers=_login(client, "remind_other")).json()["items"] == []
    assert _entries(client, headers, uob) == []
    assert client.put(url, headers=headers, json={"remind_days": 0}).status_code == 422


def test_converted_entry_keeps_its_reminder(client, rent):
    headers, uob, _, _ = rent
    entry = client.post(f"/api/v1/piggy-banks/{uob}/transactions", headers=headers, json={
        "amount": -10, "type": "expense", "date": f"{date.today().isoformat()}T00:00:00"}).json()
    rule = client.post(f"/api/v1/transactions/{entry['id']}/convert-to-recurring", headers=headers, json={
        "frequency": "weekly", "remind_days": 7}).json()
    assert rule["remind_days"] == 7
