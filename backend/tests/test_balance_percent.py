"""Amounts entered as a percentage of a PiggyBank's balance."""
import pytest
from alembic import command
from sqlalchemy import create_engine, inspect, text

from app.db.migrations import _build_alembic_config
from app.domain.balance_share import percent_to_micros, share_of_balance
from app.domain.recurring_history import HistoryError, attach_history
from app.models.piggy_bank import PiggyBank


@pytest.mark.parametrize("balance, percent, expected", [
    (100_000, 1.5, 1_500),
    (100_000, -1.5, -1_500),
    (1_000_000, 0.0041, 41),       # small monthly interest
    (50, 1, 1),                    # half a cent rounds away from zero...
    (50, -1, -1),                  # ...in both directions
    (49, 1, 0),
    (12_345, 100, 12_345),
    (9_007_199_254_740_993, 100, 9_007_199_254_740_993),  # exact beyond float precision
    (0, 5, 0),
    (-100_000, 5, 0),              # an overdraft has no share, whatever the direction
    (-100_000, -5, 0),
])
def test_share_of_balance(balance, percent, expected):
    assert share_of_balance(balance, percent_to_micros(percent)) == expected


@pytest.mark.parametrize("value", [0, 100.01, -101, 0.0000001, float("nan"), float("inf"), "x"])
def test_percent_limits(value):
    with pytest.raises(ValueError):
        percent_to_micros(value)


@pytest.fixture
def ledger(client):
    email = "percent@example.com"
    client.post("/api/v1/auth/register", json={"username": "percent", "email": email, "password": "password123"})
    token = client.post(
        "/api/v1/auth/login", data={"username": email, "password": "password123"}
    ).json()["access_token"]

    class Ledger:
        headers = {"Authorization": f"Bearer {token}"}

        def call(self, method, path, **json):
            return client.request(method, f"/api/v1{path}", headers=self.headers, json=json or None)

        def bank(self, name, currency="SGD"):
            return self.call("POST", "/piggy-banks", name=name, currency=currency).json()["id"]

        def add(self, bank, day="2026-01-01", type="income", **size):
            return self.call("POST", f"/piggy-banks/{bank}/transactions", type=type, date=f"{day}T00:00:00", **size)

        def rule(self, bank, **extra):
            return self.call("POST", "/recurring", **{
                "piggy_bank_id": bank, "balance_percent": 1, "type": "income", "description": "Interest",
                "frequency": "monthly", "start_date": "2099-01-31", **extra,
            })

        def run(self, as_of):
            return self.call("POST", "/recurring/run-due", as_of=as_of).json()["posted_count"]

        def entries(self, bank):
            rows = self.call("GET", f"/piggy-banks/{bank}/transactions").json()
            return sorted((row["date"][:10], row["amount"]) for row in rows)

    return Ledger()


def test_one_time_uses_the_balance_on_its_date(ledger):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    ledger.add(bank, day="2026-03-01", amount=500)
    assert ledger.add(bank, day="2026-02-28", balance_percent=1).json()["amount"] == 10
    assert ledger.add(bank, day="2026-03-01", type="expense", balance_percent=-10).json()["amount"] == -151
    assert ledger.add(bank, day="2026-03-02", type="transfer_out", balance_percent=-1).json()["amount"] == -13.59


@pytest.mark.parametrize("size", [{}, {"amount": 5, "balance_percent": 5}, {"balance_percent": 0}, {"balance_percent": 101}])
def test_size_must_be_exactly_one_valid_value(ledger, size):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    assert ledger.add(bank, **size).status_code == 422
    assert ledger.call("POST", "/pending-transactions", piggy_bank_id=bank, **size).status_code == 422
    assert ledger.call("POST", "/recurring", piggy_bank_id=bank, start_date="2099-01-01", **size).status_code == 422


def test_nothing_is_recorded_without_a_positive_balance(ledger):
    bank = ledger.bank("Empty")
    assert ledger.add(bank, balance_percent=5).status_code == 400
    ledger.add(bank, type="expense", amount=-20)
    assert ledger.add(bank, balance_percent=5).status_code == 400
    assert ledger.call("POST", "/pending-transactions", piggy_bank_id=bank, balance_percent=5).status_code == 400
    assert ledger.entries(bank) == [("2026-01-01", -20)]
    assert ledger.add(bank, type="transfer_out", balance_percent=5).status_code == 400


def test_pending_amount_is_fixed_when_added(ledger):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    item = ledger.call("POST", "/pending-transactions", piggy_bank_id=bank, type="expense", balance_percent=-2.5).json()
    assert (item["amount"], item["expected_date"]) == (-25, None)
    ledger.add(bank, amount=1000)
    posted = ledger.call("POST", f"/pending-transactions/{item['id']}/confirm", date="2026-04-01T00:00:00").json()
    assert posted["amount"] == -25


def test_piggybank_transfer_moves_a_share_of_the_source(ledger):
    source, target, foreign = ledger.bank("A"), ledger.bank("B"), ledger.bank("C", "NTD")
    ledger.add(source, amount=1000)
    base = {"source_piggy_bank_id": source, "date": "2026-02-01T00:00:00", "balance_percent": 25}
    assert ledger.call("POST", "/transfers", target_piggy_bank_id=target, **base).status_code == 200
    assert ledger.call("POST", "/transfers", target_piggy_bank_id=foreign, received_amount=4500, **base).status_code == 200
    assert ledger.entries(source)[1:] == [("2026-02-01", -250), ("2026-02-01", -187.5)]
    assert ledger.entries(target) == [("2026-02-01", 250)]
    assert ledger.entries(foreign) == [("2026-02-01", 4500)]
    assert ledger.call(
        "POST", "/transfers", source_piggy_bank_id=ledger.bank("Empty"), target_piggy_bank_id=target, balance_percent=5
    ).status_code == 400


def test_each_run_uses_the_balance_on_its_own_date(ledger):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    rule = ledger.rule(bank).json()
    assert (rule["balance_percent"], rule["amount"], rule["accounts"][0]["amount"]) == (1, 10, 10)
    # Created after the percentage rule, but due the same day: it still counts first.
    ledger.call("POST", "/recurring", piggy_bank_id=bank, amount=100, type="income",
                frequency="monthly", start_date="2099-01-31")
    assert ledger.run("2099-02-28") == 4
    assert ledger.run("2099-02-28") == 0
    # 1% of 1100, then 1% of 1111 + 100.
    assert ledger.entries(bank)[1:] == [
        ("2099-01-31", 11), ("2099-01-31", 100), ("2099-02-28", 12.11), ("2099-02-28", 100),
    ]


def test_run_without_a_balance_is_skipped_once(ledger):
    bank = ledger.bank("UOB")
    ledger.rule(bank)
    assert ledger.run("2099-01-31") == 0
    ledger.add(bank, amount=1000)
    assert ledger.run("2099-01-31") == 0
    rule = ledger.call("GET", "/recurring").json()[0]
    assert (rule["status"], rule["next_run_date"]) == ("active", "2099-02-28")
    kinds = [note["kind"] for note in ledger.call("GET", "/notifications").json()["items"]]
    assert kinds.count("recurring_skipped") == 1
    assert ledger.run("2099-02-28") == 1


def test_confirmed_percentage_runs_wait_in_pending(ledger):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    ledger.rule(bank, flexible_date=True, type="transfer_out", balance_percent=-2)
    assert ledger.run("2099-01-31") == 0
    [item] = ledger.call("GET", "/pending-transactions").json()
    assert (item["amount"], item["original_amount"], item["expected_date"]) == (-20, None, None)


def test_percentage_rule_needs_one_bank_in_its_currency(ledger):
    a, b, ntd = ledger.bank("A"), ledger.bank("B"), ledger.bank("C", "NTD")
    split = [{"piggy_bank_id": a}, {"piggy_bank_id": b}]
    assert ledger.rule(None, accounts=split).status_code == 400
    assert ledger.rule(a, currency="NTD").status_code == 400
    assert ledger.rule(a, type="transfer_out").status_code == 400
    rule = ledger.rule(a).json()
    path = f"/recurring/{rule['id']}"
    assert ledger.call("PUT", path, accounts=split).status_code == 400
    assert ledger.call("PUT", path, currency="NTD").status_code == 400
    moved = ledger.call("PUT", path, accounts=[{"piggy_bank_id": ntd}]).json()
    assert (moved["currency"], moved["piggy_bank_id"], moved["requires_confirmation"]) == ("NTD", ntd, False)


def test_schedule_switches_between_percentage_and_amount(ledger):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    path = f"/recurring/{ledger.rule(bank).json()['id']}"
    fixed = ledger.call("PUT", path, amount=7).json()
    assert (fixed["amount"], fixed["balance_percent"]) == (7, None)
    percent = ledger.call("PUT", path, balance_percent=3).json()
    assert (percent["amount"], percent["balance_percent"]) == (30, 3)
    assert ledger.call("PUT", path, status="paused").json()["balance_percent"] == 3
    assert ledger.call("PUT", path, status="active").json()["is_covered"] is True
    assert ledger.call("PUT", path, amount=1, balance_percent=1).status_code == 422
    ledger.run("2099-01-31")
    assert ledger.entries(bank)[-1] == ("2099-01-31", 30)


def test_history_can_be_attached_to_a_percentage_schedule(ledger, db):
    bank = ledger.bank("UOB")
    ledger.add(bank, amount=1000)
    past = ledger.add(bank, day="2026-01-31", amount=0.04).json()["id"]
    history = dict(
        user_id=db.get(PiggyBank, bank).user_id, piggy_bank_id=bank, tx_type="income", category="Interest",
        description="Interest", frequency="monthly", start_date="2026-01-31", next_run_date="2099-02-28",
        transaction_ids=[past], requires_confirmation=True,
    )
    with pytest.raises(HistoryError):
        attach_history(db, amount=1, balance_percent=1, **history)
    attach_history(db, balance_percent=0.5, interval=6, **history)
    db.commit()
    assert ledger.run("2099-02-28") == 0
    [item] = ledger.call("GET", "/pending-transactions").json()
    assert (item["amount"], item["expected_date"]) == (5, "2099-02-28")
    [rule] = ledger.call("GET", "/recurring").json()
    assert (rule["next_run_date"], rule["execution_count"]) == ("2099-08-31", 2)
    assert ledger.entries(bank) == [("2026-01-01", 1000), ("2026-01-31", 0.04)]


def test_migration_0016_keeps_rules_and_pauses_percentages_on_downgrade(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'percent.db'}")
    cfg = _build_alembic_config(engine)

    def migrate(step, revision):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            step(cfg, revision)

    migrate(command.upgrade, "0015_recurring_accounts")
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')")
        for rule_id in (1, 2):
            conn.exec_driver_sql(
                "INSERT INTO recurring_rules (id, user_id, amount_minor, currency, start_date, next_run_date) "
                f"VALUES ({rule_id}, 1, 500, 'SGD', '2026-01-01', '2027-01-01')"
            )
    migrate(command.upgrade, "head")
    with engine.begin() as conn:
        assert conn.execute(text("SELECT amount_minor, balance_percent_micros FROM recurring_rules")).fetchall() == [
            (500, None), (500, None)]
        conn.exec_driver_sql("UPDATE recurring_rules SET amount_minor = 0, balance_percent_micros = 1000000 WHERE id = 2")
    migrate(command.downgrade, "0015_recurring_accounts")
    with engine.connect() as conn:
        assert [row[0] for row in conn.execute(text("SELECT status FROM recurring_rules ORDER BY id"))] == ["active", "paused"]
    assert "balance_percent_micros" not in {c["name"] for c in inspect(engine).get_columns("recurring_rules")}
    engine.dispose()
