from app.domain.category_changes import category_usage
from tests.test_backup import headers_for
from tests.test_category_totals import add, make_bank


def setup_used_category(client, name):
    """A user whose `Flowers` category is used by every kind of item."""
    headers = headers_for(client, name)
    bank = make_bank(client, headers)
    ids = {category: client.post("/api/v1/categories", headers=headers, json={"name": category}).json()["id"]
           for category in ("Flowers", "Gift", "Salary")}
    add(client, headers, bank, -5, "expense", "Flowers")
    add(client, headers, bank, 3, "transfer_in", "flowers")
    add(client, headers, bank, -2, "expense", "Gift")
    assert client.post("/api/v1/pending-transactions", headers=headers, json={
        "piggy_bank_id": bank, "amount": -4, "type": "expense", "category": "Flowers"}).status_code == 200
    assert client.post("/api/v1/recurring", headers=headers, json={
        "piggy_bank_id": bank, "amount": -1, "type": "expense", "category": "Flowers",
        "frequency": "monthly", "start_date": "2099-01-01"}).status_code == 200
    plan = client.post("/api/v1/planning/plans", headers=headers, json={
        "name": "P", "period": "monthly", "start_date": "2026-05-01", "income_mode": "actual",
        "income_categories": ["Flowers"], "allocations": [
            {"name": "A", "percentage": 10, "categories": ["Flowers"]},
            {"name": "B", "percentage": 10, "categories": ["Gift"]}]})
    assert plan.status_code == 201, plan.text
    return headers, bank, ids


def state(client, headers, bank):
    plan = client.get("/api/v1/planning/plans", headers=headers).json()[0]
    get = lambda path: client.get(f"/api/v1/{path}", headers=headers).json()
    return {
        "transactions": sorted((tx["amount"], tx["category"]) for tx in get(f"piggy-banks/{bank}/transactions")),
        "pending": [item["category"] for item in get("pending-transactions")],
        "recurring": [rule["category"] for rule in get("recurring")],
        "income": plan["income_categories"],
        "caps": [item["categories"] for item in plan["allocations"]],
        "balance": get(f"piggy-banks/{bank}/balance")["balance"],
    }


def test_rename_reaches_everything_and_only_this_user(client):
    headers, bank, ids = setup_used_category(client, "change_rename")
    other, other_bank, _ = setup_used_category(client, "change_other")
    url = f"/api/v1/categories/{ids['Flowers']}"
    assert client.get(f"{url}/usage", headers=headers).json() == {
        "transactions": 2, "pending": 1, "recurring": 1, "plans": 1}
    client.put(url, headers=headers, json={"counts_in_totals": False})
    renamed = client.put(url, headers=headers, json={"new_name": " Blooms "})
    assert renamed.json()["name"] == "Blooms"
    assert state(client, headers, bank) == {
        "transactions": [(-5, "Blooms"), (-2, "Gift"), (3, "Blooms")], "pending": ["Blooms"], "recurring": ["Blooms"],
        "income": ["Blooms"], "caps": [["Blooms"], ["Gift"]], "balance": -4}
    rows = client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json()
    assert {row["category"]: row["counts_in_totals"] for row in rows} == {"Blooms": False, "Gift": True}
    assert state(client, other, other_bank)["pending"] == ["Flowers"]

    for bad, status in (("gift", 400), ("  ", 422), ("x" * 101, 422)):
        assert client.put(url, headers=headers, json={"new_name": bad}).status_code == status
    assert client.put(url, headers=headers, json={"new_name": "BLOOMS"}).json()["name"] == "BLOOMS"
    for call in (client.get(f"{url}/usage", headers=other), client.put(url, headers=other, json={"new_name": "Z"}),
                 client.delete(f"{url}?clear=true", headers=other)):
        assert call.status_code == 404


def test_delete_in_use_needs_a_choice_then_moves(client):
    headers, bank, ids = setup_used_category(client, "change_move")
    other_id = setup_used_category(client, "change_move_other")[2]["Gift"]
    url = f"/api/v1/categories/{ids['Flowers']}"
    before = state(client, headers, bank)
    for query, status in (("", 409), (f"?move_to={ids['Flowers']}", 400), (f"?move_to={other_id}", 404),
                          (f"?move_to={ids['Gift']}&clear=true", 400)):
        assert client.delete(url + query, headers=headers).status_code == status
    assert state(client, headers, bank) == before

    assert client.delete(f"{url}?move_to={ids['Gift']}", headers=headers).status_code == 200
    # The cap that already had Gift keeps it: a category belongs to one cap.
    assert state(client, headers, bank) == {
        "transactions": [(-5, "Gift"), (-2, "Gift"), (3, "Gift")], "pending": ["Gift"], "recurring": ["Gift"],
        "income": ["Gift"], "caps": [[], ["Gift"]], "balance": -4}
    assert [c["name"] for c in client.get("/api/v1/categories", headers=headers).json()] == ["Gift", "Salary"]


def test_delete_can_clear_and_unused_needs_no_choice(client):
    headers, bank, ids = setup_used_category(client, "change_clear")
    assert client.delete(f"/api/v1/categories/{ids['Salary']}", headers=headers).status_code == 200
    assert client.delete(f"/api/v1/categories/{ids['Flowers']}?clear=true", headers=headers).status_code == 200
    after = state(client, headers, bank)
    assert sorted(after["transactions"], key=lambda row: row[0]) == [(-5, None), (-2, "Gift"), (3, None)]
    # An empty income list would mean all income, so the plan keeps following the same entries.
    assert (after["income"], after["caps"], after["balance"]) == (["Uncategorized"], [["Uncategorized"], ["Gift"]], -4)


def test_piggybank_transfer_labels_are_not_user_categories(client, db):
    headers = headers_for(client, "change_transfer")
    a, b = make_bank(client, headers, "A"), make_bank(client, headers, "B")
    category = client.post("/api/v1/categories", headers=headers, json={"name": "Transfer In"}).json()
    client.post("/api/v1/transfers", headers=headers, json={
        "source_piggy_bank_id": a, "target_piggy_bank_id": b, "amount": 5})
    assert category_usage(db, category["user_id"], "Transfer In")["transactions"] == 0
    client.put(f"/api/v1/categories/{category['id']}", headers=headers, json={"new_name": "Renamed"})
    legs = client.get(f"/api/v1/piggy-banks/{b}/transactions", headers=headers).json()
    assert [leg["category"] for leg in legs] == ["Transfer In"]
