"""Limits on plan items, and the goals an enabled plan creates."""
from io import BytesIO

from alembic import command
from openpyxl import load_workbook
from sqlalchemy import create_engine, inspect

from app.db.migrations import _build_alembic_config
from tests.test_backup import headers_for, upload

GOALS = "/api/v1/planning/goals"
PLANS = "/api/v1/planning/plans"
FUND = {"name": "Emergency Fund", "kind": "goal", "percentage": 30, "limit": 40000}
MEALS = {"name": "Meals", "percentage": 10, "categories": ["Meal"], "limit": 600.5}


def _plan(*items, **extra):
    return {"name": "Plan A", "start_date": "2027-03-01", "allocations": list(items), **extra}


def _goals(client, headers):
    return [(g["name"], g["currency"], g["target"], g["amount"]) for g in client.get(GOALS, headers=headers).json()]


def _post(client, headers, *items, **extra):
    res = client.post(PLANS, headers=headers, json=_plan(*items, **extra))
    assert res.status_code == 201, res.text
    return res.json()


def test_enabling_a_plan_creates_its_goals_once_and_disabling_keeps_them(client):
    headers = headers_for(client, "limit_enable")
    currency = "SGD"
    assert client.put("/api/v1/auth/me", headers=headers, json={"display_currency": currency}).status_code == 200
    plan = _post(client, headers, MEALS, FUND)
    assert [item["limit"] for item in plan["allocations"]] == [600.5, 40000]
    assert _goals(client, headers) == []

    active = f"{PLANS}/{plan['id']}/active"
    enabled = client.patch(active, headers=headers, json={"is_active": True}).json()
    assert _goals(client, headers) == [("Emergency Fund", currency, 40000, 0)]
    # The goal now keeps the amount to reach; the cap keeps its limit.
    goal_id = client.get(GOALS, headers=headers).json()[0]["id"]
    assert [(item["limit"], item["goal_ids"]) for item in enabled["allocations"]] == [(600.5, []), (None, [goal_id])]

    client.put(f"{GOALS}/{goal_id}", headers=headers, json={"name": "Emergency Fund", "target": 45000, "amount": 4200})
    for is_active in (False, True):
        client.patch(active, headers=headers, json={"is_active": is_active})
        assert _goals(client, headers) == [("Emergency Fund", currency, 45000, 4200)]
    assert client.delete(f"{PLANS}/{plan['id']}", headers=headers).status_code == 204
    assert _goals(client, headers) == [("Emergency Fund", currency, 45000, 4200)]


def test_a_plan_links_an_existing_goal_with_the_same_name(client):
    headers = headers_for(client, "limit_match")
    currency = "SGD"
    assert client.put("/api/v1/auth/me", headers=headers, json={"display_currency": currency}).status_code == 200
    for name, code in (("emergency  fund", currency), ("Trip", "XAU")):
        client.post(GOALS, headers=headers, json={"name": name, "currency": code, "amount": 50, "target": 100})
    _post(client, headers, FUND, {**FUND, "name": "Trip", "limit": 9}, is_active=True)
    # An amount in another currency is not comparable, so that goal keeps its own.
    assert _goals(client, headers) == [("emergency fund", currency, 40000, 50), ("Trip", "XAU", 100, 50)]

    # One goal cannot be filled by two items.
    fund = client.get(GOALS, headers=headers).json()[0]["id"]
    clash = _plan({"name": "Other", "kind": "goal", "percentage": 1, "goal_ids": [fund]}, FUND, is_active=True)
    assert client.post(PLANS, headers=headers, json=clash).status_code == 422


def test_saving_an_active_plan_creates_new_goals_and_a_deleted_goal_stays_deleted(client):
    headers = headers_for(client, "limit_save")
    plan = _post(client, headers, MEALS, is_active=True)
    url = f"{PLANS}/{plan['id']}"
    assert client.put(url, headers=headers, json=_plan(MEALS, FUND)).status_code == 200
    goal = client.get(GOALS, headers=headers).json()[0]
    client.delete(f"{GOALS}/{goal['id']}", headers=headers)
    for is_active in (False, True):
        client.patch(f"{url}/active", headers=headers, json={"is_active": is_active})
    assert _goals(client, headers) == []


def test_backup_keeps_limits(client):
    source = headers_for(client, "limit_src")
    _post(client, source, MEALS, FUND)
    exported = client.get("/api/v1/backup/export", headers=source).content
    target = headers_for(client, "limit_dst")
    assert upload(client, target, exported).status_code == 200
    items = client.get(PLANS, headers=target).json()[0]["allocations"]
    assert [item["limit"] for item in items] == [600.5, 40000]

    # A backup made before limits existed
    workbook = load_workbook(BytesIO(exported))
    workbook["Plan Items"].delete_cols(11)
    workbook["Plan Items"].delete_rows(3)
    older = BytesIO()
    workbook.save(older)
    old = headers_for(client, "limit_old")
    assert upload(client, old, older.getvalue()).status_code == 200
    assert client.get(PLANS, headers=old).json()[0]["allocations"][0]["limit"] is None

    for number, value in enumerate((0, -1, "x", 1.234)):
        workbook = load_workbook(BytesIO(exported))
        workbook["Plan Items"]["K2"] = value
        broken = BytesIO()
        workbook.save(broken)
        assert upload(client, headers_for(client, f"limit_bad_{number}"), broken.getvalue()).status_code == 400


def test_migration_0017_keeps_plans_and_round_trips(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'limits.db'}")
    cfg = _build_alembic_config(engine)

    def migrate(step, revision):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            step(cfg, revision)

    def rows():
        with engine.connect() as conn:
            return conn.exec_driver_sql("SELECT id, name, amount_minor, goal_ids_json FROM plan_allocations").fetchall()

    migrate(command.upgrade, "0016_recurring_balance_percent")
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')")
        conn.exec_driver_sql("INSERT INTO monthly_plans (id, user_id, start_date) VALUES (1, 1, '2027-03-01')")
        conn.exec_driver_sql("INSERT INTO plan_allocations (id, plan_id, name, amount_minor, goal_ids_json) VALUES (4, 1, 'Fund', 500, '[1]')")
    before = rows()
    migrate(command.upgrade, "head")
    assert rows() == before == [(4, "Fund", 500, "[1]")]
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT limit_minor FROM plan_allocations").scalar() is None
    migrate(command.downgrade, "0016_recurring_balance_percent")
    assert rows() == before
    assert "limit_minor" not in {column["name"] for column in inspect(engine).get_columns("plan_allocations")}
    engine.dispose()
