from io import BytesIO

from openpyxl import load_workbook
from sqlalchemy import create_engine, inspect

from alembic import command
from app.db.migrations import _build_alembic_config
from tests.test_backup import headers_for, upload


def make_bank(client, headers, name="Main"):
    return client.post("/api/v1/piggy-banks", headers=headers, json={"name": name}).json()["id"]


def add(client, headers, bank, amount, kind, category):
    response = client.post(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers, json={
        "amount": amount, "type": kind, "category": category, "description": "x", "date": "2026-05-01T00:00:00"})
    assert response.status_code == 200, response.text
    return response.json()


def flags(client, headers, bank):
    rows = client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json()
    return {row["id"]: row["counts_in_totals"] for row in rows}


def test_category_left_out_of_totals_but_not_balance(client):
    headers, other = headers_for(client, "totals_a"), headers_for(client, "totals_b")
    bank, other_bank = make_bank(client, headers), make_bank(client, other)
    held = client.post("/api/v1/categories", headers=headers, json={"name": "Held"}).json()
    assert held["counts_in_totals"] is True
    client.post("/api/v1/categories", headers=other, json={"name": "Held"})

    bank_in = add(client, headers, bank, 100, "transfer_in", "held")
    bank_out = add(client, headers, bank, -40, "transfer_out", "Held")
    meal = add(client, headers, bank, -10, "expense", "Meal")
    plain = add(client, headers, bank, 5, "income", None)
    theirs = add(client, other, other_bank, 7, "income", "Held")
    assert all(flags(client, headers, bank).values())

    url = f"/api/v1/categories/{held['id']}"
    assert client.put(url, headers=other, json={"counts_in_totals": False}).status_code == 404
    saved = client.put(url, headers=headers, json={"counts_in_totals": False}).json()
    assert (saved["name"], saved["counts_in_totals"]) == ("Held", False)

    assert flags(client, headers, bank) == {
        bank_in["id"]: False, bank_out["id"]: False, meal["id"]: True, plain["id"]: True}
    assert flags(client, other, other_bank) == {theirs["id"]: True}
    assert client.get(f"/api/v1/piggy-banks/{bank}/balance", headers=headers).json()["balance"] == 55
    stats = client.get("/api/v1/statistics/", headers=headers).json()[0]
    assert (stats["income"], stats["expense"], stats["category_expenses"]) == (5, 10, {"Meal": 10})
    assert add(client, headers, bank, -1, "expense", "Held")["counts_in_totals"] is False

    # Renaming alone keeps the choice, and turning it on again restores the totals.
    assert client.put(url, headers=headers, json={"name": "Held", "new_name": "Held"}).json()["counts_in_totals"] is False
    client.put(url, headers=headers, json={"counts_in_totals": True})
    assert all(flags(client, headers, bank).values())


def test_piggybank_transfer_still_works_with_a_left_out_category(client):
    headers = headers_for(client, "totals_transfer")
    a, b = make_bank(client, headers, "A"), make_bank(client, headers, "B")
    client.post("/api/v1/categories", headers=headers, json={"name": "Held", "counts_in_totals": False})
    response = client.post("/api/v1/transfers", headers=headers, json={
        "source_piggy_bank_id": a, "target_piggy_bank_id": b, "amount": 5})
    assert response.status_code == 200, response.text
    assert client.get("/api/v1/statistics/", headers=headers).json()[0]["income"] == 0


def test_backup_keeps_the_choice_and_reads_older_sheets(client):
    source = headers_for(client, "totals_source")
    make_bank(client, source)
    client.post("/api/v1/categories", headers=source, json={"name": "Held", "counts_in_totals": False})
    client.post("/api/v1/categories", headers=source, json={"name": "Meal"})
    content = client.get("/api/v1/backup/export", headers=source).content

    def imported(name, data):
        target = headers_for(client, name)
        response = upload(client, target, data)
        assert response.status_code == 200, response.text
        return {row["name"]: row["counts_in_totals"] for row in client.get("/api/v1/categories", headers=target).json()}

    assert imported("totals_new", content) == {"Held": False, "Meal": True}

    def edited(change):
        workbook = load_workbook(BytesIO(content))
        change(workbook["Categories"])
        out = BytesIO()
        workbook.save(out)
        return out.getvalue()

    assert imported("totals_old", edited(lambda sheet: sheet.delete_cols(2))) == {"Held": True, "Meal": True}
    broken = edited(lambda sheet: sheet.cell(2, 2, "maybe"))
    assert upload(client, headers_for(client, "totals_bad"), broken).status_code == 400


def test_migration_0018_counts_everything_and_round_trips(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'totals.db'}")
    cfg = _build_alembic_config(engine)

    def migrate(step, revision):
        with engine.begin() as conn:
            cfg.attributes["connection"] = conn
            step(cfg, revision)

    migrate(command.upgrade, "0017_plan_item_limits")
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')")
        conn.exec_driver_sql("INSERT INTO categories (id, name, user_id) VALUES (3, 'Meal', 1)")
    migrate(command.upgrade, "head")
    with engine.connect() as conn:
        assert conn.exec_driver_sql("SELECT name, counts_in_totals FROM categories").fetchall() == [("Meal", 1)]
    migrate(command.downgrade, "0017_plan_item_limits")
    assert "counts_in_totals" not in {column["name"] for column in inspect(engine).get_columns("categories")}
    engine.dispose()
