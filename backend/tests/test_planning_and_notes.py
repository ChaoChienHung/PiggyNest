from sqlalchemy import create_engine, inspect, text

from tests.test_backup import headers_for, upload
from app.db.migrations import run_migrations
from app.models.planning import FinanceNote, MonthlyPlan, PlanAllocation


def _register_and_login(client, username: str, email: str, password: str = "secret123") -> dict[str, str]:
    reg = client.post(
        "/api/v1/auth/register",
        json={"username": username, "email": email, "password": password},
    )
    assert reg.status_code == 200, reg.text
    login = client.post(
        "/api/v1/auth/login",
        data={"username": email, "password": password},
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def test_planning_and_notes_legacy_toggles_are_not_exposed(client):
    headers_a = _register_and_login(client, "plan_user_a", "plan_a@example.com")
    headers_b = _register_and_login(client, "plan_user_b", "plan_b@example.com")

    me_a = client.post("/api/v1/auth/test-token", headers=headers_a).json()
    # Both Budget Planning and Finance Notes are built-in: no module toggles are exposed.
    assert "monthly_planning_enabled" not in me_a
    assert "finance_notes_enabled" not in me_a

    upd = client.put(
        "/api/v1/auth/me",
        headers=headers_a,
        # Legacy clients may still send the old flags; they are safely ignored.
        json={"monthly_planning_enabled": True, "finance_notes_enabled": False},
    )
    assert upd.status_code == 200
    assert "monthly_planning_enabled" not in upd.json()
    assert "finance_notes_enabled" not in upd.json()

    me_b = client.post("/api/v1/auth/test-token", headers=headers_b).json()
    assert "monthly_planning_enabled" not in me_b
    assert "finance_notes_enabled" not in me_b

    # Both endpoints are accessible directly without toggling anything
    assert client.get("/api/v1/planning/plans", headers=headers_b).status_code == 200
    assert client.get("/api/v1/notes", headers=headers_b).status_code == 200


def test_finance_notes_available_without_any_toggle(client):
    headers = _register_and_login(client, "notes_default", "notes_default@example.com")
    assert client.get("/api/v1/notes", headers=headers).status_code == 200
    created = client.post(
        "/api/v1/notes",
        headers=headers,
        json={"title": "Plan", "content": "1. Savings: **30%**\n- [ ] Review"},
    )
    assert created.status_code == 201
    assert created.json()["content"] == "1. Savings: **30%**\n- [ ] Review"


def test_monthly_plan_default_and_upsert(client):
    headers = _register_and_login(client, "planner", "planner@example.com")

    default_res = client.get("/api/v1/planning/plan", headers=headers)
    assert default_res.status_code == 200
    default_data = default_res.json()
    assert default_data["exists"] is False
    assert default_data["id"] is None
    assert default_data["name"] == "My Plan"
    assert default_data["period"] == "monthly"
    assert default_data["start_date"].endswith("-01")
    assert default_data["income_mode"] == "actual"
    assert default_data["manual_income"] is None
    assert default_data["allocations"] == []
    assert "savings_target_pct" not in default_data

    save_res = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "period": "weekly",
            "start_date": "2027-01-25",
            "income_mode": "manual",
            "manual_income": "65000.50",
            "allocations": [
                {"name": "Savings", "percentage": "25.00"},
                {"name": "Essentials", "percentage": "50.00", "categories": ["Food", "Rent", "Food"]},
                {"name": "Lifestyle", "percentage": "25.00", "categories": ["Entertainment"]},
            ],
        },
    )
    assert save_res.status_code == 200, save_res.text
    saved = save_res.json()
    assert saved["exists"] is True
    assert isinstance(saved["id"], int)
    assert saved["period"] == "weekly"
    assert saved["income_mode"] == "manual"
    assert saved["manual_income"] == 65000.5
    assert saved["start_date"] == "2027-01-25"
    assert [item["name"] for item in saved["allocations"]] == ["Savings", "Essentials", "Lifestyle"]
    assert saved["allocations"][1]["categories"] == ["Food", "Rent"]
    assert saved["allocations"][1]["amount"] is None
    assert saved["allocations"][2]["sort_order"] == 2

    # Update replaces allocations cleanly, keeps the same plan row, and switches back to actual mode
    update_res = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "period": "yearly",
            "income_mode": "actual",
            "manual_income": None,
            "allocations": [{"name": "Living", "percentage": "40", "categories": ["Food"]}],
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["id"] == saved["id"]
    assert updated["period"] == "yearly"
    assert updated["income_mode"] == "actual"
    assert updated["manual_income"] is None
    assert len(updated["allocations"]) == 1
    assert len(updated["start_date"]) == 10

    fetched = client.get("/api/v1/planning/plan", headers=headers).json()
    assert fetched["exists"] is True
    assert fetched["period"] == "yearly"
    assert len(fetched["allocations"]) == 1


def test_plan_user_example_with_fixed_amount_cap(client):
    """The owner's monthly example plus a fixed-amount cap that needs an expected income."""
    headers = _register_and_login(client, "example_planner", "example_planner@example.com")

    res = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "period": "monthly",
            "income_mode": "manual",
            "manual_income": 50000,
            "allocations": [
                {"name": "孝親費・父", "percentage": 10},
                {"name": "孝親費・母", "percentage": 10},
                {"name": "儲蓄", "percentage": 30},
                {"name": "Utilities", "percentage": 10, "categories": ["Utilities"]},
                {"name": "Rental", "amount": 5000, "categories": ["Rent"]},
                {"name": "個人發展投資", "percentage": 10},
                {"name": "理財投資", "percentage": 10},
            ],
        },
    )
    assert res.status_code == 200, res.text
    rental = res.json()["allocations"][4]
    assert rental["percentage"] is None
    assert rental["amount"] == 5000.0

    # 90% + 5,000 / 50,000 (10%) = 100% is allowed; one more cent of amount is not
    over = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": 50000,
            "allocations": [
                {"name": "Savings", "percentage": 90},
                {"name": "Rental", "amount": "5000.01"},
            ],
        },
    )
    assert over.status_code == 422


def test_plan_items_have_kind_period_and_target_banks(client):
    headers = _register_and_login(client, "target_planner", "target_planner@example.com")
    other = _register_and_login(client, "target_other", "target_other@example.com")
    savings = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "Savings"}).json()["id"]
    fund = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "Fund"}).json()["id"]
    foreign = client.post("/api/v1/piggy-banks", headers=other, json={"name": "Theirs"}).json()["id"]

    def put(allocations, **plan):
        body = {"period": "monthly", "income_mode": "manual", "manual_income": 50000, "allocations": allocations}
        body.update(plan)
        return client.put("/api/v1/planning/plan", headers=headers, json=body)

    res = put([
        {"name": "Savings", "kind": "target", "percentage": 30, "piggy_bank_ids": [savings, fund, savings]},
        {"name": "Food", "period": "daily", "amount": 300, "categories": ["Food"]},
        {"name": "Fun", "percentage": 10, "categories": ["Fun"]},
    ])
    assert res.status_code == 200, res.text
    items = res.json()["allocations"]
    assert [(i["kind"], i["period"]) for i in items] == [("target", "monthly"), ("cap", "daily"), ("cap", "monthly")]
    assert items[0]["piggy_bank_ids"] == [savings, fund]
    assert items[0]["categories"] == []
    assert items[2]["piggy_bank_ids"] == []

    # A deleted PiggyBank drops out of the target's list.
    assert client.delete(f"/api/v1/piggy-banks/{fund}", headers=headers).status_code in (200, 204)
    fetched = client.get("/api/v1/planning/plan", headers=headers).json()
    assert fetched["allocations"][0]["piggy_bank_ids"] == [savings]

    # Fixed amounts are converted to the plan period: 1,000/day = 30,416.67/month = 60.83%.
    assert put([
        {"name": "Food", "period": "daily", "amount": 1000},
        {"name": "Rest", "percentage": 39},
    ]).status_code == 200
    assert put([
        {"name": "Food", "period": "daily", "amount": 1000},
        {"name": "Rest", "percentage": 40},
    ]).status_code == 422

    bad_items = [
        {"name": "Savings", "kind": "target", "percentage": 10},
        {"name": "Savings", "kind": "target", "percentage": 10, "piggy_bank_ids": [savings], "categories": ["Food"]},
        {"name": "Food", "percentage": 10, "piggy_bank_ids": [savings]},
        {"name": "Savings", "kind": "target", "percentage": 10, "piggy_bank_ids": [foreign]},
        {"name": "Savings", "kind": "target", "percentage": 10, "piggy_bank_ids": [999999]},
        {"name": "Food", "kind": "floor", "percentage": 10},
        {"name": "Food", "period": "hourly", "percentage": 10},
    ]
    for item in bad_items:
        assert put([item]).status_code == 422, item

    # One PiggyBank cannot feed two targets.
    assert put([
        {"name": "Savings", "kind": "target", "percentage": 10, "piggy_bank_ids": [savings]},
        {"name": "Fund", "kind": "target", "percentage": 10, "piggy_bank_ids": [savings]},
    ]).status_code == 422


def test_monthly_plan_validation_errors(client):
    headers = _register_and_login(client, "plan_val", "plan_val@example.com")

    def put(body):
        return client.put("/api/v1/planning/plan", headers=headers, json=body)

    # Total percentage > 100%
    assert put({
        "allocations": [
            {"name": "Savings", "percentage": 30},
            {"name": "Essentials", "percentage": 50, "categories": ["Food"]},
            {"name": "Fun", "percentage": 25, "categories": ["Games"]},
        ],
    }).status_code == 422

    # Duplicate bucket name (case-insensitive)
    assert put({
        "allocations": [
            {"name": "Essentials", "percentage": 30, "categories": ["Food"]},
            {"name": "essentials", "percentage": 20, "categories": ["Rent"]},
        ],
    }).status_code == 422

    # Duplicate category across two buckets
    assert put({
        "allocations": [
            {"name": "Essentials", "percentage": 30, "categories": ["Food"]},
            {"name": "Lifestyle", "percentage": 20, "categories": ["food", "Travel"]},
        ],
    }).status_code == 422

    # Unknown period or invalid start date
    assert put({"period": "hourly", "allocations": []}).status_code == 422
    assert put({"start_date": "2027-02-30", "allocations": []}).status_code == 422

    # Exactly one of percentage or amount
    assert put({"allocations": [{"name": "X"}]}).status_code == 422
    assert put({
        "income_mode": "manual",
        "manual_income": 1000,
        "allocations": [{"name": "X", "percentage": 10, "amount": 100}],
    }).status_code == 422

    # Fixed amounts need a manual expected income
    assert put({"allocations": [{"name": "Rent", "amount": 100}]}).status_code == 422
    # Non-positive or sub-cent amount
    for bad in (0, -5, "10.001"):
        assert put({
            "income_mode": "manual",
            "manual_income": 1000,
            "allocations": [{"name": "Rent", "amount": bad}],
        }).status_code == 422

    # Manual income mode missing, zero, negative or sub-cent manual_income
    for manual in (None, 0, -100, "100.123"):
        assert put({"income_mode": "manual", "manual_income": manual, "allocations": []}).status_code == 422


def test_finance_notes_crud_ordering_and_user_isolation(client):
    headers_a = _register_and_login(client, "notes_a", "notes_a@example.com")
    headers_b = _register_and_login(client, "notes_b", "notes_b@example.com")

    # Blank title rejected
    blank = client.post("/api/v1/notes", headers=headers_a, json={"title": "   ", "content": "hi"})
    assert blank.status_code == 422

    n1 = client.post(
        "/api/v1/notes",
        headers=headers_a,
        json={"title": "First note", "content": "Details 1", "is_pinned": False},
    )
    assert n1.status_code == 201
    n1_id = n1.json()["id"]

    n2 = client.post(
        "/api/v1/notes",
        headers=headers_a,
        json={"title": "Pinned rule", "content": "Save 30%", "is_pinned": True},
    )
    assert n2.status_code == 201
    n2_id = n2.json()["id"]

    n3 = client.post(
        "/api/v1/notes",
        headers=headers_a,
        json={"title": "Third note", "content": "Details 3", "is_pinned": False},
    )
    assert n3.status_code == 201
    n3_id = n3.json()["id"]

    # Pinned note first, then newest updated
    listed = client.get("/api/v1/notes", headers=headers_a).json()
    assert [item["id"] for item in listed] == [n2_id, n3_id, n1_id]

    # Edit and pin toggle
    edited = client.put(
        f"/api/v1/notes/{n1_id}",
        headers=headers_a,
        json={"title": "Updated first", "content": "New body", "is_pinned": True},
    )
    assert edited.status_code == 200
    assert edited.json()["title"] == "Updated first"
    assert edited.json()["is_pinned"] is True

    # User B cannot see or mutate User A's notes or plan
    assert client.get("/api/v1/notes", headers=headers_b).json() == []
    assert client.put(
        f"/api/v1/notes/{n1_id}", headers=headers_b, json={"title": "Hack"}
    ).status_code == 404
    assert client.delete(f"/api/v1/notes/{n1_id}", headers=headers_b).status_code == 404

    client.put(
        "/api/v1/planning/plan",
        headers=headers_a,
        json={"income_mode": "actual", "allocations": [{"name": "Savings", "percentage": 35}]},
    )
    plan_b = client.get("/api/v1/planning/plan", headers=headers_b).json()
    assert plan_b["exists"] is False

    # Delete owned note
    del_res = client.delete(f"/api/v1/notes/{n3_id}", headers=headers_a)
    assert del_res.status_code == 200
    assert len(client.get("/api/v1/notes", headers=headers_a).json()) == 2


def test_delete_user_cleans_up_planning_and_notes(client, db):
    headers = _register_and_login(client, "cleanup_user", "cleanup@example.com")
    me = client.post("/api/v1/auth/test-token", headers=headers).json()
    user_id = me["id"]

    client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "actual",
            "allocations": [{"name": "Food", "percentage": 20, "categories": ["Food"]}],
        },
    )
    client.post(
        "/api/v1/notes",
        headers=headers,
        json={"title": "To delete", "content": "bye", "is_pinned": True},
    )

    assert db.query(MonthlyPlan).filter(MonthlyPlan.user_id == user_id).count() == 1
    assert db.query(PlanAllocation).count() >= 1
    assert db.query(FinanceNote).filter(FinanceNote.user_id == user_id).count() == 1

    del_res = client.delete("/api/v1/auth/me", headers=headers)
    assert del_res.status_code == 200
    assert db.query(MonthlyPlan).filter(MonthlyPlan.user_id == user_id).count() == 0
    assert db.query(FinanceNote).filter(FinanceNote.user_id == user_id).count() == 0


def test_migration_0004_planning_and_notes_schema(tmp_path):
    db_path = tmp_path / "m0004.db"
    engine = create_engine(f"sqlite:///{db_path}")
    run_migrations(engine)

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    assert {"monthly_plans", "plan_allocations", "finance_notes"}.issubset(tables)

    user_cols = {col["name"] for col in inspector.get_columns("users")}
    assert {"monthly_planning_enabled", "finance_notes_enabled"}.issubset(user_cols)

    with engine.connect() as conn:
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    assert version == "0016_recurring_balance_percent"
    engine.dispose()


def test_multiple_budget_plans_single_active_disable_and_isolation(client):
    headers_a = _register_and_login(client, "multi_plan_a", "multi_a@example.com")
    headers_b = _register_and_login(client, "multi_plan_b", "multi_b@example.com")

    # Create Plan A (active) and Plan B (inactive)
    res_a = client.post(
        "/api/v1/planning/plans",
        headers=headers_a,
        json={
            "name": "Baseline",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "is_active": True,
            "allocations": [{"name": "Food", "percentage": 30, "categories": ["Food"]}],
        },
    )
    assert res_a.status_code == 201, res_a.text
    plan_a = res_a.json()
    assert plan_a["is_active"] is True

    res_b = client.post(
        "/api/v1/planning/plans",
        headers=headers_a,
        json={
            "name": "Travel Mode",
            "period": "weekly",
            "start_date": "2026-12-07",
            "income_mode": "manual",
            "manual_income": 20000,
            "is_active": False,
            "allocations": [{"name": "Flights", "amount": 5000, "categories": ["Travel"]}],
        },
    )
    assert res_b.status_code == 201, res_b.text
    plan_b = res_b.json()
    assert plan_b["is_active"] is False

    listed = client.get("/api/v1/planning/plans", headers=headers_a)
    assert listed.status_code == 200
    assert [(p["name"], p["is_active"]) for p in listed.json()] == [
        ("Baseline", True),
        ("Travel Mode", False),
    ]

    # Activating Plan B automatically disables Plan A, and /plan follows the active plan
    enable_b = client.patch(
        f"/api/v1/planning/plans/{plan_b['id']}/active",
        headers=headers_a,
        json={"is_active": True},
    )
    assert enable_b.status_code == 200
    assert enable_b.json()["is_active"] is True

    listed_after_switch = client.get("/api/v1/planning/plans", headers=headers_a).json()
    assert [(p["name"], p["is_active"]) for p in listed_after_switch] == [
        ("Baseline", False),
        ("Travel Mode", True),
    ]
    assert client.get("/api/v1/planning/plan", headers=headers_a).json()["id"] == plan_b["id"]

    # Enabling with a start date moves cycle 0; without one the date stays
    plan_b_active_url = f"/api/v1/planning/plans/{plan_b['id']}/active"
    fresh = client.patch(
        plan_b_active_url, headers=headers_a, json={"is_active": True, "start_date": "2027-04-01"}
    )
    assert fresh.status_code == 200
    assert fresh.json()["start_date"] == "2027-04-01"
    assert fresh.json()["allocations"] == plan_b["allocations"]
    kept = client.patch(plan_b_active_url, headers=headers_a, json={"is_active": True})
    assert kept.json()["start_date"] == "2027-04-01"

    # Disabling Plan B keeps both saved plans with none active
    disable_b = client.patch(
        f"/api/v1/planning/plans/{plan_b['id']}/active",
        headers=headers_a,
        json={"is_active": False},
    )
    assert disable_b.status_code == 200
    assert disable_b.json()["is_active"] is False
    listed_none_active = client.get("/api/v1/planning/plans", headers=headers_a).json()
    assert [(p["name"], p["is_active"]) for p in listed_none_active] == [
        ("Baseline", False),
        ("Travel Mode", False),
    ]

    # Updating Plan A by ID keeps B untouched and leaves A inactive unless is_active is set
    upd_a = client.put(
        f"/api/v1/planning/plans/{plan_a['id']}",
        headers=headers_a,
        json={
            "name": "Baseline v2",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "allocations": [{"name": "Groceries", "percentage": 25, "categories": ["Food"]}],
        },
    )
    assert upd_a.status_code == 200
    assert upd_a.json()["name"] == "Baseline v2"
    assert upd_a.json()["is_active"] is False

    # User B isolation
    assert client.get("/api/v1/planning/plans", headers=headers_b).json() == []
    assert (
        client.put(
            f"/api/v1/planning/plans/{plan_a['id']}",
            headers=headers_b,
            json={"name": "Hack", "allocations": []},
        ).status_code
        == 404
    )
    assert (
        client.patch(
            f"/api/v1/planning/plans/{plan_b['id']}/active",
            headers=headers_b,
            json={"is_active": True},
        ).status_code
        == 404
    )
    assert client.delete(f"/api/v1/planning/plans/{plan_a['id']}", headers=headers_b).status_code == 404

    # Deleting Plan A leaves Plan B intact
    assert client.delete(f"/api/v1/planning/plans/{plan_a['id']}", headers=headers_a).status_code == 204
    remaining = client.get("/api/v1/planning/plans", headers=headers_a).json()
    assert [p["id"] for p in remaining] == [plan_b["id"]]


def test_plan_income_categories_save_and_survive_a_backup(client):
    source, target = headers_for(client, "income_src"), headers_for(client, "income_dst")
    plan = {
        "name": "Salary only", "start_date": "2027-03-01", "income_categories": [" Salary ", "salary", ""],
        "allocations": [{"name": "Save", "percentage": 10}],
    }
    created = client.post("/api/v1/planning/plans", headers=source, json=plan)
    assert created.status_code == 201, created.text
    assert created.json()["income_categories"] == ["Salary"]

    exported = client.get("/api/v1/backup/export", headers=source).content
    assert upload(client, target, exported).status_code == 200
    assert client.get("/api/v1/planning/plans", headers=target).json()[0]["income_categories"] == ["Salary"]

    # Leaving it out counts all income again
    url = f"/api/v1/planning/plans/{created.json()['id']}"
    changed = client.put(url, headers=source, json={k: v for k, v in plan.items() if k != "income_categories"})
    assert changed.json()["income_categories"] == []
