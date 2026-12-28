"""Goals say what money is for, across PiggyBanks, without touching the ledger."""
from io import BytesIO

from openpyxl import load_workbook
import pytest

from tests.test_backup import headers_for, upload

GOALS = "/api/v1/planning/goals"
PLANS = "/api/v1/planning/plans"


def _bank(client, headers, name="Main", currency="SGD"):
    return client.post("/api/v1/piggy-banks", headers=headers, json={"name": name, "currency": currency}).json()["id"]


def _goal(client, headers, name="Emergency Fund", currency="SGD", **extra):
    res = client.post(GOALS, headers=headers, json={"name": name, "currency": currency, **extra})
    assert res.status_code == 201, res.text
    return res.json()


def _plan(*targets):
    return {
        "name": "Plan A", "period": "monthly", "start_date": "2027-03-01", "income_mode": "actual",
        "allocations": [{"kind": "target", "percentage": 10, **target} for target in targets],
    }


def test_amount_changes_are_logged_by_day_and_leave_the_ledger_alone(client):
    headers = headers_for(client, "goal_a")
    bank = _bank(client, headers)
    client.post(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers, json={"type": "income", "amount": 18000})
    ledger = client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json()

    goal = _goal(client, headers, amount=12000, target=15000)
    # What was already there is a starting amount, not something newly saved.
    assert (goal["amount"], goal["target"], goal["changes"]) == (12000, 15000, [])

    url = f"{GOALS}/{goal['id']}"

    def set_amount(amount, day):
        res = client.put(url, headers=headers, json={
            "name": "Emergency Fund", "target": 15000, "amount": amount, "day": day,
        })
        assert res.status_code == 200, res.text
        return res.json()

    assert set_amount(13000, "2027-03-05")["changes"] == [{"day": "2027-03-05", "amount": 1000}]
    assert set_amount(13500.5, "2027-03-05")["changes"] == [{"day": "2027-03-05", "amount": 1500.5}]
    updated = set_amount(11000, "2027-04-02")
    assert updated["amount"] == 11000
    assert updated["changes"][1] == {"day": "2027-04-02", "amount": -2500.5}
    # Undoing a change on the same day leaves no trace of it.
    assert len(set_amount(13500.5, "2027-04-02")["changes"]) == 1

    assert client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json() == ledger
    assert client.delete(url, headers=headers).status_code == 204
    assert client.get(GOALS, headers=headers).json() == []
    assert client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json() == ledger


@pytest.mark.parametrize("bad", [{"name": " "}, {"amount": -1}, {"amount": 1.234}, {"target": 0}, {"currency": ""}])
def test_rejects_invalid_goals(client, bad):
    headers = headers_for(client, "goal_bad")
    res = client.post(GOALS, headers=headers, json={"name": "Fund", "currency": "SGD", **bad})
    assert res.status_code == 422


def test_names_are_unique_per_user(client):
    headers = headers_for(client, "goal_names")
    _goal(client, headers, "Fund")
    assert client.post(GOALS, headers=headers, json={"name": "fund", "currency": "EUR"}).status_code == 409


def test_goals_are_private(client):
    owner, other = headers_for(client, "goal_owner"), headers_for(client, "goal_other")
    goal = _goal(client, owner)
    url = f"{GOALS}/{goal['id']}"
    assert client.get(GOALS, headers=other).json() == []
    assert client.put(url, headers=other, json={"name": "Mine", "amount": 1}).status_code == 404
    assert client.delete(url, headers=other).status_code == 404
    # Another user's goal names do not matter.
    _goal(client, other, goal["name"])



def test_plan_goal_items_share_the_total_and_keep_their_own_links(client):
    headers = headers_for(client, "goal_plan")
    bank = _bank(client, headers)
    fund, trip = _goal(client, headers)["id"], _goal(client, headers, "Trip")["id"]
    save = {"name": "Save", "percentage": 40, "piggy_bank_ids": [bank]}
    goal = {"name": "Fund", "kind": "goal", "percentage": 40, "goal_ids": [fund]}
    other = {"name": "Trip", "kind": "goal", "percentage": 20, "goal_ids": [trip]}

    created = client.post(PLANS, headers=headers, json=_plan(save, goal, other))
    assert created.status_code == 201, created.text
    assert [(a["kind"], a["piggy_bank_ids"], a["goal_ids"]) for a in created.json()["allocations"]] == [
        ("target", [bank], []), ("goal", [], [fund]), ("goal", [], [trip]),
    ]
    for items in (
        [save, {**goal, "percentage": 40.01}, other],  # above 100% together
        [{**goal, "limit": 500}],  # a linked goal keeps its own amount to reach
        [{**save, "limit": 500}],
        [{**goal, "goal_ids": [], "limit": 0}],
        [save, {**save, "name": "More", "percentage": 1, "piggy_bank_ids": []}],
        [{**goal, "goal_ids": []}],
        [{**goal, "goal_ids": [99999]}],
        [{**goal, "piggy_bank_ids": [bank]}],
        [{**save, "goal_ids": [fund]}],
        [goal, {**other, "goal_ids": [fund]}],
        [{"name": "Fun", "kind": "cap", "goal_ids": [fund]}],
    ):
        assert client.post(PLANS, headers=headers, json=_plan(*items)).status_code == 422, items

    # Goals outlive PiggyBanks; a deleted goal drops out of the plans
    assert client.delete(f"/api/v1/piggy-banks/{bank}", headers=headers).status_code == 200
    assert client.delete(f"{GOALS}/{fund}", headers=headers).status_code == 204
    assert [g["id"] for g in client.get(GOALS, headers=headers).json()] == [trip]
    assert [a["goal_ids"] for a in client.get(PLANS, headers=headers).json()[0]["allocations"]] == [[], [], [trip]]


def test_backup_round_trip_keeps_goals_and_links(client):
    source, target = headers_for(client, "goal_src"), headers_for(client, "goal_dst")
    bank = _bank(client, source)
    goal = _goal(client, source, "=Fund", amount=100, target=500)
    client.put(f"{GOALS}/{goal['id']}", headers=source, json={
        "name": "=Fund", "target": 500, "amount": 160.25, "day": "2027-03-05",
    })

    plan = _plan(
        {"name": "Save", "percentage": 40, "piggy_bank_ids": [bank]},
        {"name": "Fund", "kind": "goal", "percentage": 60, "goal_ids": [goal["id"]]},
    )
    assert client.post(PLANS, headers=source, json=plan).status_code == 201

    exported = client.get("/api/v1/backup/export", headers=source).content
    # Shift the target's ids so an unmapped link would be caught.
    _goal(client, target, "Existing")
    imported = upload(client, target, exported)
    assert imported.status_code == 200, imported.text
    assert imported.json()["goals_imported"] == 1
    copy = client.get(GOALS, headers=target).json()[-1]
    assert copy["id"] != goal["id"]
    assert (copy["name"], copy["currency"], copy["target"], copy["amount"]) == ("=Fund", "SGD", 500, 160.25)
    assert copy["changes"] == [{"day": "2027-03-05", "amount": 60.25}]
    assert [a["goal_ids"] for a in client.get(PLANS, headers=target).json()[0]["allocations"]] == [[], [copy["id"]]]

    for number, (sheet, cell, value) in enumerate((
        ("Goals", "C2", None), ("Goals", "D2", -5),
        ("Goal Changes", "C2", -900), ("Plan Items", "J3", "[999]"), ("Plan Items", "J3", "[]"),
    )):
        workbook = load_workbook(BytesIO(exported))
        workbook[sheet][cell] = value
        broken = BytesIO()
        workbook.save(broken)
        fresh = headers_for(client, f"goal_broken_{number}")
        assert upload(client, fresh, broken.getvalue()).status_code == 400, (sheet, cell)
        assert client.get("/api/v1/piggy-banks", headers=fresh).json() == []


def test_backup_import_never_changes_an_existing_goal(client):
    source, target = headers_for(client, "goal_add_src"), headers_for(client, "goal_add_dst")
    _bank(client, source)
    _goal(client, source, "Fund", amount=10)
    kept = _goal(client, target, "fund", amount=99)
    res = upload(client, target, client.get("/api/v1/backup/export", headers=source).content)
    assert res.status_code == 400
    assert client.get(GOALS, headers=target).json() == [kept]
    assert client.get("/api/v1/piggy-banks", headers=target).json() == []


def test_backup_with_savings_pockets_imports_as_goals(client):
    source, target = headers_for(client, "goal_old_src"), headers_for(client, "goal_old_dst")
    main, euro = _bank(client, source), _bank(client, source, "Euro", "EUR")
    goal = _goal(client, source, "Fund")
    plan = _plan({"name": "Fund", "piggy_bank_ids": [main]}, {"name": "Trip", "piggy_bank_ids": [euro]})
    assert client.post(PLANS, headers=source, json=plan).status_code == 201
    workbook = load_workbook(BytesIO(client.get("/api/v1/backup/export", headers=source).content))
    del workbook["Goals"], workbook["Goal Changes"]
    pockets = workbook.create_sheet("Savings Pockets")
    pockets.append(("pocket_id", "bank_id", "name", "starting_amount", "goal"))
    pockets.append((goal["id"], main, "Fund", 100, 500))
    pockets.append((goal["id"] + 1, euro, "Fund", 5, None))
    changes = workbook.create_sheet("Pocket Changes")
    changes.append(("pocket_id", "day", "amount"))
    changes.append((goal["id"], "2027-03-05", 60.25))
    items = workbook["Plan Items"]
    items.delete_cols(11)
    items["J1"], items["J2"], items["J3"] = "pocket_ids_json", f"[{goal['id']}]", "[]"
    items["I2"] = "[]"
    workbook["Financial Plans"].delete_cols(8)
    old = BytesIO()
    workbook.save(old)

    imported = upload(client, target, old.getvalue())
    assert imported.status_code == 200, imported.text
    goals = client.get(GOALS, headers=target).json()
    assert [(g["name"], g["currency"], g["amount"], g["target"]) for g in goals] == [
        ("Fund", "SGD", 160.25, 500), ("Fund (Euro)", "EUR", 5, None),
    ]
    # A target that followed a pocket is now a goal item.
    allocations = client.get(PLANS, headers=target).json()[0]["allocations"]
    assert [(a["kind"], a["goal_ids"], len(a["piggy_bank_ids"])) for a in allocations] == [
        ("goal", [goals[0]["id"]], 0), ("target", [], 1),
    ]
