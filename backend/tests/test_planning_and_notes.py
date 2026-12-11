from sqlalchemy import create_engine, inspect, text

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


def test_feature_toggles_default_false_and_persist(client):
    headers_a = _register_and_login(client, "plan_user_a", "plan_a@example.com")
    headers_b = _register_and_login(client, "plan_user_b", "plan_b@example.com")

    me_a = client.post("/api/v1/auth/test-token", headers=headers_a).json()
    assert me_a["monthly_planning_enabled"] is False
    assert me_a["finance_notes_enabled"] is False

    upd = client.put(
        "/api/v1/auth/me",
        headers=headers_a,
        json={"monthly_planning_enabled": True, "finance_notes_enabled": True},
    )
    assert upd.status_code == 200
    assert upd.json()["monthly_planning_enabled"] is True
    assert upd.json()["finance_notes_enabled"] is True

    me_a_after = client.post("/api/v1/auth/test-token", headers=headers_a).json()
    assert me_a_after["monthly_planning_enabled"] is True
    assert me_a_after["finance_notes_enabled"] is True

    me_b = client.post("/api/v1/auth/test-token", headers=headers_b).json()
    assert me_b["monthly_planning_enabled"] is False
    assert me_b["finance_notes_enabled"] is False


def test_monthly_plan_default_and_upsert(client):
    headers = _register_and_login(client, "planner", "planner@example.com")

    default_res = client.get("/api/v1/planning/plan", headers=headers)
    assert default_res.status_code == 200
    default_data = default_res.json()
    assert default_data["exists"] is False
    assert default_data["income_mode"] == "actual"
    assert default_data["manual_income"] is None
    assert default_data["savings_target_pct"] == 20.0
    assert default_data["allocations"] == []

    save_res = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": "65000.50",
            "savings_target_pct": "25.00",
            "allocations": [
                {"name": "Essentials", "percentage": "50.00", "categories": ["Food", "Rent", "Food"]},
                {"name": "Lifestyle", "percentage": "25.00", "categories": ["Entertainment", "Shopping"]},
            ],
        },
    )
    assert save_res.status_code == 200, save_res.text
    saved = save_res.json()
    assert saved["exists"] is True
    assert saved["income_mode"] == "manual"
    assert saved["manual_income"] == 65000.5
    assert saved["savings_target_pct"] == 25.0
    assert len(saved["allocations"]) == 2
    assert saved["allocations"][0]["name"] == "Essentials"
    assert saved["allocations"][0]["categories"] == ["Food", "Rent"]
    assert saved["allocations"][1]["sort_order"] == 1

    # Update replaces allocations cleanly and switches back to actual mode
    update_res = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "actual",
            "manual_income": None,
            "savings_target_pct": "30",
            "allocations": [
                {"name": "Living", "percentage": "40", "categories": ["Food"]},
            ],
        },
    )
    assert update_res.status_code == 200
    updated = update_res.json()
    assert updated["income_mode"] == "actual"
    assert updated["manual_income"] is None
    assert len(updated["allocations"]) == 1
    assert updated["allocations"][0]["name"] == "Living"

    fetched = client.get("/api/v1/planning/plan", headers=headers).json()
    assert fetched["exists"] is True
    assert len(fetched["allocations"]) == 1


def test_monthly_plan_validation_errors(client):
    headers = _register_and_login(client, "plan_val", "plan_val@example.com")

    # Total percentage > 100%
    over_pct = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "actual",
            "savings_target_pct": 30,
            "allocations": [
                {"name": "Essentials", "percentage": 50, "categories": ["Food"]},
                {"name": "Fun", "percentage": 25, "categories": ["Games"]},
            ],
        },
    )
    assert over_pct.status_code == 422

    # Duplicate bucket name (case-insensitive)
    dup_name = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "actual",
            "savings_target_pct": 20,
            "allocations": [
                {"name": "Essentials", "percentage": 30, "categories": ["Food"]},
                {"name": "essentials", "percentage": 20, "categories": ["Rent"]},
            ],
        },
    )
    assert dup_name.status_code == 422

    # Duplicate category across two buckets
    dup_cat = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "actual",
            "savings_target_pct": 20,
            "allocations": [
                {"name": "Essentials", "percentage": 30, "categories": ["Food"]},
                {"name": "Lifestyle", "percentage": 20, "categories": ["food", "Travel"]},
            ],
        },
    )
    assert dup_cat.status_code == 422

    # Manual income mode missing positive manual_income
    missing_manual = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": None,
            "savings_target_pct": 20,
            "allocations": [],
        },
    )
    assert missing_manual.status_code == 422

    zero_manual = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": 0,
            "savings_target_pct": 20,
            "allocations": [],
        },
    )
    assert zero_manual.status_code == 422

    # Negative or sub-cent manual_income
    neg_manual = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": -100,
            "savings_target_pct": 20,
            "allocations": [],
        },
    )
    assert neg_manual.status_code == 422

    subcent_manual = client.put(
        "/api/v1/planning/plan",
        headers=headers,
        json={
            "income_mode": "manual",
            "manual_income": "100.123",
            "savings_target_pct": 20,
            "allocations": [],
        },
    )
    assert subcent_manual.status_code == 422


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
        json={"income_mode": "actual", "savings_target_pct": 35, "allocations": []},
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
            "savings_target_pct": 25,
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
    assert version == "0004_planning_and_notes"
    engine.dispose()
