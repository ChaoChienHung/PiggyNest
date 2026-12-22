"""Savings pockets label parts of a PiggyBank's balance without touching the ledger."""
from io import BytesIO

from openpyxl import load_workbook
import pytest

from tests.test_backup import headers_for, upload

POCKETS = "/api/v1/planning/pockets"
PLANS = "/api/v1/planning/plans"


def _bank(client, headers, name="Main", currency="SGD"):
    return client.post("/api/v1/piggy-banks", headers=headers, json={"name": name, "currency": currency}).json()["id"]


def _pocket(client, headers, bank_id, name="Emergency Fund", **extra):
    res = client.post(POCKETS, headers=headers, json={"piggy_bank_id": bank_id, "name": name, **extra})
    assert res.status_code == 201, res.text
    return res.json()


def _plan(*targets):
    return {
        "name": "Plan A", "period": "monthly", "start_date": "2027-03-01", "income_mode": "actual",
        "allocations": [{"kind": "target", "percentage": 10, **target} for target in targets],
    }


def test_amount_changes_are_logged_by_day_and_leave_the_ledger_alone(client):
    headers = headers_for(client, "pocket_a")
    bank = _bank(client, headers)
    client.post(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers, json={"type": "income", "amount": 18000})
    ledger = client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json()

    pocket = _pocket(client, headers, bank, amount=12000, goal=15000)
    # What was already there is a starting amount, not something newly saved.
    assert (pocket["amount"], pocket["goal"], pocket["changes"]) == (12000, 15000, [])

    url = f"{POCKETS}/{pocket['id']}"

    def set_amount(amount, day):
        res = client.put(url, headers=headers, json={
            "name": "Emergency Fund", "goal": 15000, "amount": amount, "day": day,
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
    assert client.get(POCKETS, headers=headers).json() == []
    assert client.get(f"/api/v1/piggy-banks/{bank}/transactions", headers=headers).json() == ledger


@pytest.mark.parametrize("bad", [{"name": " "}, {"amount": -1}, {"amount": 1.234}, {"goal": 0}])
def test_rejects_invalid_pockets(client, bad):
    headers = headers_for(client, "pocket_bad")
    bank = _bank(client, headers)
    res = client.post(POCKETS, headers=headers, json={"piggy_bank_id": bank, "name": "Fund", **bad})
    assert res.status_code == 422


def test_names_are_unique_per_piggy_bank(client):
    headers = headers_for(client, "pocket_names")
    first, second = _bank(client, headers), _bank(client, headers, "Other")
    _pocket(client, headers, first, "Fund")
    assert client.post(POCKETS, headers=headers, json={"piggy_bank_id": first, "name": "fund"}).status_code == 409
    _pocket(client, headers, second, "Fund")


def test_pockets_are_private(client):
    owner, other = headers_for(client, "pocket_owner"), headers_for(client, "pocket_other")
    bank = _bank(client, owner)
    pocket = _pocket(client, owner, bank)
    url = f"{POCKETS}/{pocket['id']}"
    assert client.get(POCKETS, headers=other).json() == []
    assert client.put(url, headers=other, json={"name": "Mine", "amount": 1}).status_code == 404
    assert client.delete(url, headers=other).status_code == 404
    assert client.post(POCKETS, headers=other, json={"piggy_bank_id": bank, "name": "X"}).status_code == 404
    linked = _plan({"name": "Fund", "pocket_ids": [pocket["id"]]})
    assert client.post(PLANS, headers=other, json=linked).status_code == 422


def test_targets_follow_pockets_and_never_count_money_twice(client):
    headers = headers_for(client, "pocket_plan")
    bank, other_bank = _bank(client, headers), _bank(client, headers, "Other")
    fund = _pocket(client, headers, bank)["id"]
    invest = _pocket(client, headers, bank, "Investing")["id"]

    # Two pockets of one PiggyBank, and another whole PiggyBank, are separate money.
    created = client.post(PLANS, headers=headers, json=_plan(
        {"name": "Fund", "pocket_ids": [fund]},
        {"name": "Invest", "pocket_ids": [invest]},
        {"name": "Rest", "piggy_bank_ids": [other_bank]},
    ))
    assert created.status_code == 201, created.text
    assert [a["pocket_ids"] for a in created.json()["allocations"]] == [[fund], [invest], []]

    for targets in (
        [{"name": "Fund", "pocket_ids": [fund], "piggy_bank_ids": [other_bank]}],
        [{"name": "Fund"}],
        [{"name": "Fund", "pocket_ids": [fund]}, {"name": "Again", "pocket_ids": [fund]}],
        [{"name": "Fund", "pocket_ids": [fund]}, {"name": "Whole", "piggy_bank_ids": [bank]}],
        [{"name": "Fund", "pocket_ids": [99999]}],
    ):
        assert client.post(PLANS, headers=headers, json=_plan(*targets)).status_code == 422, targets

    # Deleting the PiggyBank removes its pockets, which drop out of the target.
    assert client.delete(f"/api/v1/piggy-banks/{bank}", headers=headers).status_code == 200
    assert client.get(POCKETS, headers=headers).json() == []
    assert client.get(PLANS, headers=headers).json()[0]["allocations"][0]["pocket_ids"] == []


def test_backup_round_trip_keeps_pockets_and_links(client):
    source, target = headers_for(client, "pocket_src"), headers_for(client, "pocket_dst")
    bank = _bank(client, source)
    pocket = _pocket(client, source, bank, "=Fund", amount=100, goal=500)
    client.put(f"{POCKETS}/{pocket['id']}", headers=source, json={
        "name": "=Fund", "goal": 500, "amount": 160.25, "day": "2027-03-05",
    })
    plan = _plan({"name": "Fund", "pocket_ids": [pocket["id"]]})
    assert client.post(PLANS, headers=source, json=plan).status_code == 201

    exported = client.get("/api/v1/backup/export", headers=source).content
    # Shift the target's ids so an unmapped link would be caught.
    _pocket(client, target, _bank(client, target, "Existing"))
    imported = upload(client, target, exported)
    assert imported.status_code == 200, imported.text
    assert imported.json()["pockets_imported"] == 1
    copy = client.get(POCKETS, headers=target).json()[-1]
    assert copy["id"] != pocket["id"]
    assert (copy["name"], copy["goal"], copy["amount"]) == ("=Fund", 500, 160.25)
    assert copy["changes"] == [{"day": "2027-03-05", "amount": 60.25}]
    assert client.get(PLANS, headers=target).json()[0]["allocations"][0]["pocket_ids"] == [copy["id"]]

    for sheet, cell, value in (
        ("Savings Pockets", "B2", 999), ("Savings Pockets", "D2", -5),
        ("Pocket Changes", "C2", -900), ("Plan Items", "J2", "[999]"),
    ):
        workbook = load_workbook(BytesIO(exported))
        workbook[sheet][cell] = value
        broken = BytesIO()
        workbook.save(broken)
        fresh = headers_for(client, f"pocket_{sheet[:4].strip()}_{cell}".lower())
        assert upload(client, fresh, broken.getvalue()).status_code == 400, (sheet, cell)
        assert client.get("/api/v1/piggy-banks", headers=fresh).json() == []
