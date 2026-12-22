from io import BytesIO

from openpyxl import load_workbook
from app.models.transaction import Transaction
from app.domain.transfer_repair import repair_legacy_transfers


def headers_for(client, username):
    email = f"{username}@example.com"
    assert client.post("/api/v1/auth/register", json={
        "username": username, "email": email, "password": "password"
    }).status_code == 200
    login = client.post("/api/v1/auth/login", data={"username": email, "password": "password"})
    return {"Authorization": f"Bearer {login.json()['access_token']}"}


def upload(client, headers, data):
    return client.post("/api/v1/backup/import", headers=headers, files={
        "file": ("backup.xlsx", data, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    })


def test_export_import_round_trip_and_transfer_pair(client):
    source = headers_for(client, "backup_source")
    target = headers_for(client, "backup_target")
    first = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Savings", "currency": "SGD"}).json()["id"]
    second = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Travel", "currency": "SGD"}).json()["id"]
    assert client.post("/api/v1/categories", headers=source, json={"name": "Salary"}).status_code == 201
    client.post(f"/api/v1/piggy-banks/{first}/transactions", headers=source, json={
        "amount": 150, "type": "income", "description": "=not a formula", "category": "Salary"
    })
    transfer = client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": first, "target_piggy_bank_id": second, "amount": 40,
        "description": "trip",
    })
    assert transfer.status_code == 200

    exported = client.get("/api/v1/backup/export", headers=source)
    assert exported.status_code == 200
    workbook = load_workbook(BytesIO(exported.content), data_only=False)
    assert workbook.sheetnames == [
        "Piggy Banks",
        "Transactions",
        "Categories",
        "Savings Pockets",
        "Pocket Changes",
        "Financial Plans",
        "Plan Items",
        "Finance Notes",
    ]
    rows = list(workbook["Transactions"].values)[1:]
    assert len(rows) == 3
    assert rows[1][0] != rows[2][0]
    assert rows[0][5] == "=not a formula"
    assert workbook["Transactions"]["F2"].data_type == "s"
    assert rows[1][7] == rows[2][7] and rows[1][7]

    imported = upload(client, target, exported.content)
    assert imported.status_code == 200, imported.text
    assert imported.json() == {
        "piggy_banks_imported": 2,
        "transactions_imported": 3,
        "categories_imported": 1,
        "pockets_imported": 0,
        "plans_imported": 0,
        "notes_imported": 0,
    }
    assert [item["name"] for item in client.get("/api/v1/categories", headers=target).json()] == ["Salary"]
    banks = {bank["name"]: bank for bank in client.get("/api/v1/piggy-banks", headers=target).json()}
    assert {name: bank["currency"] for name, bank in banks.items()} == {"Savings": "SGD", "Travel": "SGD"}
    assert client.get(f"/api/v1/piggy-banks/{banks['Savings']['id']}/balance", headers=target).json()["balance"] == 110
    assert client.get(f"/api/v1/piggy-banks/{banks['Travel']['id']}/balance", headers=target).json()["balance"] == 40
    imported_legs = [
        tx for bank in banks.values()
        for tx in client.get(f"/api/v1/piggy-banks/{bank['id']}/transactions", headers=target).json()
        if tx["type"] == "transfer"
    ]
    assert len(imported_legs) == 2
    assert imported_legs[0]["id"] != imported_legs[1]["id"]
    assert imported_legs[0]["transaction_id"] == imported_legs[1]["transaction_id"]

    # Import is add-only and rejects the whole file on a name collision.
    duplicate = upload(client, target, exported.content)
    assert duplicate.status_code == 400
    assert len(client.get("/api/v1/piggy-banks", headers=target).json()) == 2

    # Deleting either linked leg removes both sides of the transfer.
    assert client.delete(f"/api/v1/transactions/{imported_legs[0]['id']}", headers=target).status_code == 200
    assert client.get(f"/api/v1/piggy-banks/{banks['Savings']['id']}/balance", headers=target).json()["balance"] == 150
    assert client.get(f"/api/v1/piggy-banks/{banks['Travel']['id']}/balance", headers=target).json()["balance"] == 0


def test_import_rejects_broken_transfer_atomically(client):
    source = headers_for(client, "broken_source")
    target = headers_for(client, "broken_target")
    a = client.post("/api/v1/piggy-banks", headers=source, json={"name": "A"}).json()["id"]
    b = client.post("/api/v1/piggy-banks", headers=source, json={"name": "B"}).json()["id"]
    client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": a, "target_piggy_bank_id": b, "amount": 12,
    })
    workbook = load_workbook(BytesIO(client.get("/api/v1/backup/export", headers=source).content))
    workbook["Transactions"]["C3"] = 13
    output = BytesIO()
    workbook.save(output)
    result = upload(client, target, output.getvalue())
    assert result.status_code == 400
    assert client.get("/api/v1/piggy-banks", headers=target).json() == []


def test_export_pairs_unambiguous_older_transfers(client, db):
    source = headers_for(client, "older_source")
    a = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Old_A"}).json()["id"]
    b = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Old_B"}).json()["id"]
    client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": a, "target_piggy_bank_id": b,
        "amount": 25, "description": "historical",
    })
    db.query(Transaction).filter(Transaction.piggy_bank_id.in_([a, b])).update(
        {Transaction.transfer_group_id: None}, synchronize_session=False
    )
    db.commit()
    workbook = load_workbook(BytesIO(client.get("/api/v1/backup/export", headers=source).content))
    rows = list(workbook["Transactions"].values)[1:]
    assert rows[0][7] and rows[0][7] == rows[1][7]
    matched, unresolved = repair_legacy_transfers(db, apply=True)
    assert len(matched) == 1 and unresolved == []
    db.commit()
    # Old rows have no persisted shared ID; deletion still removes both sides
    # when the historical records can be matched uniquely.
    old_entries = [tx for tx in db.query(Transaction).filter(Transaction.piggy_bank_id.in_([a, b])).all()]
    assert client.delete(f"/api/v1/transactions/{old_entries[0].id}", headers=source).status_code == 200
    assert db.query(Transaction).filter(Transaction.piggy_bank_id.in_([a, b])).count() == 0


def test_external_transfer_backup_round_trip(client):
    source = headers_for(client, "external_source")
    target = headers_for(client, "external_target")
    bank_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Savings"}).json()["id"]
    created = client.post(f"/api/v1/piggy-banks/{bank_id}/transactions", headers=source, json={
        "type": "transfer_out", "amount": -12, "description": "External payment",
    }).json()
    exported = client.get("/api/v1/backup/export", headers=source)
    workbook = load_workbook(BytesIO(exported.content))
    row = list(workbook["Transactions"].values)[1]
    assert row[7] == f"entry:{created['id']}"
    assert upload(client, target, exported.content).status_code == 200
    imported_bank = client.get("/api/v1/piggy-banks", headers=target).json()[0]["id"]
    entries = client.get(f"/api/v1/piggy-banks/{imported_bank}/transactions", headers=target).json()
    assert len(entries) == 1 and entries[0]["type"] == "transfer_out"
    assert entries[0]["transaction_id"] == f"entry:{entries[0]['id']}"


def test_cross_currency_transfer_backup_round_trip_and_bank_transfer(client):
    source = headers_for(client, 'cross_backup_source')
    target = headers_for(client, 'cross_backup_target')
    sgd = client.post('/api/v1/piggy-banks', headers=source,
                      json={'name': 'Singapore', 'currency': 'SGD'}).json()['id']
    ntd = client.post('/api/v1/piggy-banks', headers=source,
                      json={'name': 'Taiwan', 'currency': 'NTD'}).json()['id']
    transfer = client.post('/api/v1/transfers', headers=source, json={
        'source_piggy_bank_id': sgd, 'target_piggy_bank_id': ntd,
        'amount': 10, 'received_amount': 235, 'date': '2025-02-04T00:00:00',
    })
    assert transfer.status_code == 200, transfer.text
    bank_transfer = client.post(f'/api/v1/piggy-banks/{sgd}/transactions', headers=source, json={
        'type': 'transfer_out', 'amount': -3, 'description': 'Outside account',
    })
    assert bank_transfer.status_code == 200
    exported = client.get('/api/v1/backup/export', headers=source)
    assert exported.status_code == 200
    imported = upload(client, target, exported.content)
    assert imported.status_code == 200, imported.text
    banks = {bank['name']: bank['id'] for bank in client.get('/api/v1/piggy-banks', headers=target).json()}
    debit = client.get(f"/api/v1/piggy-banks/{banks['Singapore']}/transactions", headers=target).json()
    credit = client.get(f"/api/v1/piggy-banks/{banks['Taiwan']}/transactions", headers=target).json()
    assert sorted(tx['amount'] for tx in debit) == [-10, -3]
    assert len(credit) == 1 and credit[0]['amount'] == 235
    assert next(tx for tx in debit if tx['type'] == 'transfer')['transaction_id'] == credit[0]['transaction_id']
    assert next(tx for tx in debit if tx['type'] == 'transfer_out')['transaction_id'].startswith('entry:')
    assert credit[0]['date'].startswith('2025-02-04')
    assert client.delete(f"/api/v1/piggy-banks/{banks['Taiwan']}", headers=target).status_code == 200
    remaining = client.get(f"/api/v1/piggy-banks/{banks['Singapore']}/transactions", headers=target).json()
    assert len(remaining) == 1 and remaining[0]['type'] == 'transfer_out'


def test_full_backup_round_trip_with_plans_notes_and_active_preservation(client):
    source = headers_for(client, "full_backup_src")
    target_a = headers_for(client, "full_backup_dst_a")
    target_b = headers_for(client, "full_backup_dst_b")

    # Offset IDs on target_a and create an existing active plan on target_b
    client.post("/api/v1/piggy-banks", headers=target_a, json={"name": "ExistingDummy"})
    client.post("/api/v1/piggy-banks", headers=target_a, json={"name": "ExistingDummy2"})
    assert client.post(
        "/api/v1/planning/plans",
        headers=target_b,
        json={
            "name": "Existing Active",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "is_active": True,
            "allocations": [{"name": "Rent", "percentage": 40, "categories": ["Rent"]}],
        },
    ).status_code == 201

    main_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Main", "currency": "NTD"}).json()["id"]
    vault_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Vault", "currency": "NTD"}).json()["id"]
    client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": main_id, "target_piggy_bank_id": vault_id, "amount": 500,
    })
    client.post(f"/api/v1/piggy-banks/{main_id}/transactions", headers=source, json={
        "type": "transfer_out", "amount": -100, "description": "External",
    })

    assert client.post(
        "/api/v1/planning/plans",
        headers=source,
        json={
            "name": "Core Budget",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "is_active": True,
            "allocations": [
                {"name": "Food Cap", "kind": "cap", "period": "weekly", "percentage": 25, "categories": ["Food"]},
                {"name": "Emergency Save", "kind": "target", "period": "monthly", "percentage": 20, "piggy_bank_ids": [vault_id]},
            ],
        },
    ).status_code == 201
    assert client.post(
        "/api/v1/planning/plans",
        headers=source,
        json={
            "name": "Travel Mode",
            "period": "weekly",
            "start_date": "2026-12-07",
            "income_mode": "manual",
            "manual_income": 20000,
            "is_active": False,
            "allocations": [{"name": "Flights", "kind": "cap", "period": "weekly", "amount": 5000, "categories": ["Travel"]}],
        },
    ).status_code == 201

    assert client.post(
        "/api/v1/notes",
        headers=source,
        json={"title": "Formula Note", "content": "=1+1\n\n$FV = PV(1+r)^n$", "is_pinned": True},
    ).status_code == 201
    assert client.post(
        "/api/v1/notes",
        headers=source,
        json={"title": "Blank Note", "content": "", "is_pinned": False},
    ).status_code == 201

    exported = client.get("/api/v1/backup/export", headers=source)
    assert exported.status_code == 200
    wb = load_workbook(BytesIO(exported.content), data_only=False)
    assert wb["Finance Notes"]["C2"].data_type == "s"

    # Import into Target A (no active plan yet): remaps target PiggyBank IDs and preserves active flag
    res_a = upload(client, target_a, exported.content)
    assert res_a.status_code == 200, res_a.text
    assert res_a.json() == {
        "piggy_banks_imported": 2,
        "transactions_imported": 3,
        "categories_imported": 0,
        "pockets_imported": 0,
        "plans_imported": 2,
        "notes_imported": 2,
    }
    banks_a = {b["name"]: b["id"] for b in client.get("/api/v1/piggy-banks", headers=target_a).json()}
    assert banks_a["Vault"] != vault_id
    plans_a = client.get("/api/v1/planning/plans", headers=target_a).json()
    assert [(p["name"], p["is_active"]) for p in plans_a] == [("Core Budget", True), ("Travel Mode", False)]
    assert plans_a[0]["allocations"][1]["piggy_bank_ids"] == [banks_a["Vault"]]
    assert plans_a[1]["allocations"][0]["amount"] == 5000.0
    notes_a = client.get("/api/v1/notes", headers=target_a).json()
    assert [(n["title"], n["content"], n["is_pinned"]) for n in notes_a] == [
        ("Formula Note", "=1+1\n\n$FV = PV(1+r)^n$", True),
        ("Blank Note", "", False),
    ]

    # Import into Target B (already has an active plan): keeps Existing Active enabled, imported plans disabled
    res_b = upload(client, target_b, exported.content)
    assert res_b.status_code == 200, res_b.text
    plans_b = client.get("/api/v1/planning/plans", headers=target_b).json()
    assert [(p["name"], p["is_active"]) for p in plans_b] == [
        ("Existing Active", True),
        ("Core Budget", False),
        ("Travel Mode", False),
    ]


def test_legacy_three_sheet_backup_still_imports(client):
    source = headers_for(client, "legacy3_src")
    target = headers_for(client, "legacy3_dst")
    bank_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Cash"}).json()["id"]
    client.post(f"/api/v1/piggy-banks/{bank_id}/transactions", headers=source, json={
        "type": "income", "amount": 50, "category": "Salary",
    })
    wb = load_workbook(BytesIO(client.get("/api/v1/backup/export", headers=source).content))
    for sheet_name in ("Savings Pockets", "Pocket Changes", "Financial Plans", "Plan Items", "Finance Notes"):
        del wb[sheet_name]
    out = BytesIO()
    wb.save(out)

    res = upload(client, target, out.getvalue())
    assert res.status_code == 200, res.text
    assert res.json()["piggy_banks_imported"] == 1
    assert res.json()["plans_imported"] == 0
    assert res.json()["notes_imported"] == 0


def test_import_rejects_invalid_plan_atomically(client):
    source = headers_for(client, "badplan_src")
    target = headers_for(client, "badplan_dst")
    vault_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Vault"}).json()["id"]
    client.post(
        "/api/v1/planning/plans",
        headers=source,
        json={
            "name": "P1",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "is_active": True,
            "allocations": [{"name": "Save", "kind": "target", "percentage": 20, "piggy_bank_ids": [vault_id]}],
        },
    )
    client.post(
        "/api/v1/planning/plans",
        headers=source,
        json={
            "name": "P2",
            "period": "monthly",
            "start_date": "2026-12-01",
            "income_mode": "actual",
            "is_active": False,
            "allocations": [{"name": "Cap", "kind": "cap", "percentage": 10, "categories": ["Food"]}],
        },
    )
    client.post("/api/v1/notes", headers=source, json={"title": "Keep atomic", "content": "x"})

    raw = client.get("/api/v1/backup/export", headers=source).content

    # Case 1: unknown target PiggyBank ID in Plan Items
    wb1 = load_workbook(BytesIO(raw))
    wb1["Plan Items"]["I2"] = "[99999]"
    out1 = BytesIO()
    wb1.save(out1)
    assert upload(client, target, out1.getvalue()).status_code == 400
    assert client.get("/api/v1/piggy-banks", headers=target).json() == []
    assert client.get("/api/v1/planning/plans", headers=target).json() == []
    assert client.get("/api/v1/notes", headers=target).json() == []

    # Case 2: two active plans inside one workbook
    wb2 = load_workbook(BytesIO(raw))
    wb2["Financial Plans"]["G3"] = True
    out2 = BytesIO()
    wb2.save(out2)
    assert upload(client, target, out2.getvalue()).status_code == 400
    assert client.get("/api/v1/piggy-banks", headers=target).json() == []
    assert client.get("/api/v1/planning/plans", headers=target).json() == []
    assert client.get("/api/v1/notes", headers=target).json() == []


def test_export_import_double_round_trip_preserves_all_data_and_balances(client):
    source = headers_for(client, "double_rt_src")
    target_1 = headers_for(client, "double_rt_dst1")
    target_2 = headers_for(client, "double_rt_dst2")

    # Offset IDs on target_1 with a pre-existing PiggyBank before Round 1 import
    client.post("/api/v1/piggy-banks", headers=target_1, json={"name": "ExistingOffset", "currency": "NTD"})

    cash_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Cash", "currency": "NTD"}).json()["id"]
    bank_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Bank_NTD", "currency": "NTD"}).json()["id"]
    sgd_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "Travel_SGD", "currency": "SGD"}).json()["id"]

    for cat in ("Food", "Salary", "Travel"):
        assert client.post("/api/v1/categories", headers=source, json={"name": cat}).status_code == 201

    client.post(f"/api/v1/piggy-banks/{bank_id}/transactions", headers=source, json={
        "amount": 50000, "type": "income", "category": "Salary", "description": "月薪",
    })
    client.post(f"/api/v1/piggy-banks/{cash_id}/transactions", headers=source, json={
        "amount": -123.45, "type": "expense", "category": "Food", "description": "午餐便當",
    })
    client.post(f"/api/v1/piggy-banks/{cash_id}/transactions", headers=source, json={
        "amount": -10, "type": "expense", "category": "Food", "description": "=SUM(A1:A2)",
    })
    assert client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": bank_id, "target_piggy_bank_id": cash_id,
        "amount": 3000, "description": "ATM withdrawal",
    }).status_code == 200
    assert client.post("/api/v1/transfers", headers=source, json={
        "source_piggy_bank_id": bank_id, "target_piggy_bank_id": sgd_id,
        "amount": 2400, "received_amount": 100, "description": "FX exchange",
    }).status_code == 200
    client.post(f"/api/v1/piggy-banks/{sgd_id}/transactions", headers=source, json={
        "amount": -50, "type": "transfer_out", "description": "Overseas transfer",
    })
    client.post(f"/api/v1/piggy-banks/{sgd_id}/transactions", headers=source, json={
        "amount": 25, "type": "transfer_in", "description": "Refund",
    })

    assert client.post("/api/v1/planning/plans", headers=source, json={
        "name": "主計畫",
        "period": "weekly",
        "start_date": "2026-12-01",
        "income_mode": "actual",
        "is_active": True,
        "allocations": [
            {"name": "飲食上限", "kind": "cap", "period": "monthly", "percentage": 20, "categories": ["Food"]},
            {"name": "旅遊儲蓄", "kind": "target", "period": "monthly", "percentage": 30, "piggy_bank_ids": [sgd_id]},
        ],
    }).status_code == 201
    assert client.post("/api/v1/planning/plans", headers=source, json={
        "name": "Vacation",
        "period": "monthly",
        "start_date": "2026-12-10",
        "income_mode": "manual",
        "manual_income": 60000,
        "is_active": False,
        "allocations": [
            {"name": "Flight Cap", "kind": "cap", "period": "monthly", "amount": 5000, "categories": ["Travel"]},
        ],
    }).status_code == 201

    assert client.post("/api/v1/notes", headers=source, json={
        "title": "複利筆記",
        "content": "| Item | Formula |\n| --- | --- |\n| FV | $FV = PV(1+r)^n$ |\n\n$$\\sum_{t=1}^{n} CF_t$$",
        "is_pinned": True,
    }).status_code == 201
    assert client.post("/api/v1/notes", headers=source, json={
        "title": "Empty Note",
        "content": "",
        "is_pinned": False,
    }).status_code == 201

    def snapshot(headers, expected_bank_names):
        banks = {b["name"]: b for b in client.get("/api/v1/piggy-banks", headers=headers).json()}
        id_to_name = {b["id"]: b["name"] for b in banks.values()}
        balances = {
            name: client.get(f"/api/v1/piggy-banks/{banks[name]['id']}/balance", headers=headers).json()["balance"]
            for name in expected_bank_names
        }
        txs_by_bank = {
            name: sorted(
                (
                    tx["amount"],
                    tx["type"],
                    tx["category"],
                    tx["description"],
                    tx["transaction_id"].startswith("entry:"),
                )
                for tx in client.get(f"/api/v1/piggy-banks/{banks[name]['id']}/transactions", headers=headers).json()
            )
            for name in expected_bank_names
        }
        categories = [c["name"] for c in client.get("/api/v1/categories", headers=headers).json()]
        plans = [
            (
                p["name"], p["period"], p["start_date"], p["income_mode"], p["manual_income"], p["is_active"],
                [
                    (
                        a["name"], a["kind"], a["period"], a["percentage"], a["amount"],
                        a["categories"], sorted(id_to_name[bid] for bid in a["piggy_bank_ids"]),
                    )
                    for a in p["allocations"]
                ],
            )
            for p in client.get("/api/v1/planning/plans", headers=headers).json()
        ]
        notes = [
            (n["title"], n["content"], n["is_pinned"])
            for n in client.get("/api/v1/notes", headers=headers).json()
        ]
        return balances, txs_by_bank, categories, plans, notes

    # Round 1: source -> target_1
    export_1 = client.get("/api/v1/backup/export", headers=source)
    assert export_1.status_code == 200
    imp_1 = upload(client, target_1, export_1.content)
    assert imp_1.status_code == 200, imp_1.text
    assert imp_1.json() == {
        "piggy_banks_imported": 3,
        "transactions_imported": 9,
        "categories_imported": 3,
        "pockets_imported": 0,
        "plans_imported": 2,
        "notes_imported": 2,
    }

    # Round 2: target_1 -> target_2
    export_2 = client.get("/api/v1/backup/export", headers=target_1)
    assert export_2.status_code == 200
    imp_2 = upload(client, target_2, export_2.content)
    assert imp_2.status_code == 200, imp_2.text
    assert imp_2.json() == {
        "piggy_banks_imported": 4,
        "transactions_imported": 9,
        "categories_imported": 3,
        "pockets_imported": 0,
        "plans_imported": 2,
        "notes_imported": 2,
    }

    expected_names = ["Cash", "Bank_NTD", "Travel_SGD"]
    snap_src = snapshot(source, expected_names)
    snap_1 = snapshot(target_1, expected_names)
    snap_2 = snapshot(target_2, expected_names)

    assert snap_1 == snap_src
    assert snap_2 == snap_src
    assert snap_src[0] == {"Cash": 2866.55, "Bank_NTD": 44600.0, "Travel_SGD": 75.0}


def test_cross_currency_entry_backup_round_trip_and_pre_fx_sheet(client):
    source = headers_for(client, "fx_backup_src")
    target = headers_for(client, "fx_backup_dst")
    target_old = headers_for(client, "fx_backup_old")
    bank_id = client.post("/api/v1/piggy-banks", headers=source, json={"name": "UOB", "currency": "SGD"}).json()["id"]
    pending = client.post("/api/v1/recurring", headers=source, json={
        "piggy_bank_id": bank_id, "amount": -1000, "currency": "NTD", "type": "expense",
        "frequency": "monthly", "start_date": "2026-11-01", "end_date": "2026-11-30",
    })
    assert pending.status_code == 200, pending.text
    client.post("/api/v1/recurring/run-due", headers=source, json={"as_of": "2026-11-30"})
    item = client.get("/api/v1/pending-transactions", headers=source).json()[0]
    client.post(f"/api/v1/pending-transactions/{item['id']}/confirm", headers=source, json={"amount": -41.5})

    raw = client.get("/api/v1/backup/export", headers=source).content
    wb = load_workbook(BytesIO(raw))
    sheet = wb["Transactions"]
    assert [c.value for c in sheet[1]][-2:] == ["original_amount", "original_currency"]
    assert [sheet.cell(2, 3).value, sheet.cell(2, 9).value, sheet.cell(2, 10).value] == [-41.5, -1000, "NTD"]

    assert upload(client, target, raw).status_code == 200
    new_bank = client.get("/api/v1/piggy-banks", headers=target).json()[0]
    txs = client.get(f"/api/v1/piggy-banks/{new_bank['id']}/transactions", headers=target).json()
    assert [(t["amount"], t["original_amount"], t["original_currency"]) for t in txs] == [(-41.5, -1000.0, "NTD")]

    # A workbook exported before revision 0008 (8 transaction columns) still imports.
    sheet.delete_cols(9, 2)
    out = BytesIO()
    wb.save(out)
    assert upload(client, target_old, out.getvalue()).status_code == 200
    old_bank = client.get("/api/v1/piggy-banks", headers=target_old).json()[0]
    txs = client.get(f"/api/v1/piggy-banks/{old_bank['id']}/transactions", headers=target_old).json()
    assert [(t["amount"], t["original_amount"]) for t in txs] == [(-41.5, None)]
