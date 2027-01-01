import pytest

from app.domain.recurring import advance_date


def _register_and_login(client, username: str, email: str, password: str = "password123"):
    client.post(
        "/api/v1/auth/register",
        json={"username": username, "email": email, "password": password},
    )
    res = client.post(
        "/api/v1/auth/login",
        data={"username": email, "password": password},
    )
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def user_a(client):
    headers = _register_and_login(client, "alice_pnr", "alice_pnr@example.com")
    pb = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "CardBank", "currency": "NTD"}).json()
    return headers, pb


@pytest.fixture
def user_b(client):
    headers = _register_and_login(client, "bob_pnr", "bob_pnr@example.com")
    pb = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "BobBank", "currency": "USD"}).json()
    return headers, pb


def test_advance_date_handles_month_end_and_leap_year():
    assert advance_date("2026-01-31", "monthly", 1, anchor_day=31) == "2026-02-28"
    assert advance_date("2026-02-28", "monthly", 1, anchor_day=31) == "2026-03-31"
    assert advance_date("2024-02-29", "yearly", 1, anchor_day=29) == "2025-02-28"
    assert advance_date("2026-11-01", "weekly", 2) == "2026-11-15"
    assert advance_date("2026-11-01", "daily", 5) == "2026-11-06"


def test_pending_transaction_lifecycle_and_notifications(client, user_a, user_b):
    headers_a, pb_a = user_a
    headers_b, _ = user_b

    # Stage a delayed credit-card charge with no decided date yet
    create_res = client.post(
        "/api/v1/pending-transactions",
        headers=headers_a,
        json={
            "piggy_bank_id": pb_a["id"],
            "amount": -1250.5,
            "type": "expense",
            "category": "Shopping",
            "description": "Online order (delayed billing)",
        },
    )
    assert create_res.status_code == 200, create_res.text
    pending = create_res.json()
    assert pending["status"] == "pending"
    assert pending["expected_date"] is None
    assert pending["piggy_bank_name"] == "CardBank"

    # Pending items must NOT affect settled PiggyBank balance before confirmation,
    # while Available Balance reflects staged pending totals.
    bal = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/balance", headers=headers_a).json()
    assert bal["balance"] == 0.0
    assert bal["pending_amount"] == -1250.5
    assert bal["pending_count"] == 1
    assert bal["available_balance"] == -1250.5
    assert bal["transaction_count"] == 0

    # Cross-user isolation
    assert client.get("/api/v1/pending-transactions", headers=headers_b).json() == []
    assert client.put(
        f"/api/v1/pending-transactions/{pending['id']}",
        headers=headers_b,
        json={"description": "Hacked"},
    ).status_code == 404
    assert client.post(
        f"/api/v1/pending-transactions/{pending['id']}/confirm",
        headers=headers_b,
        json={},
    ).status_code == 404
    assert client.delete(
        f"/api/v1/pending-transactions/{pending['id']}",
        headers=headers_b,
    ).status_code == 404

    # Edit pending item before confirmation
    edit_res = client.put(
        f"/api/v1/pending-transactions/{pending['id']}",
        headers=headers_a,
        json={"amount": -1300.0, "expected_date": "2026-11-25"},
    )
    assert edit_res.status_code == 200
    assert edit_res.json()["amount"] == -1300.0
    assert edit_res.json()["expected_date"] == "2026-11-25"

    bal_edited = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/balance", headers=headers_a).json()
    assert bal_edited["balance"] == 0.0
    assert bal_edited["pending_amount"] == -1300.0
    assert bal_edited["pending_count"] == 1
    assert bal_edited["available_balance"] == -1300.0

    # Confirm with final settlement date
    confirm_res = client.post(
        f"/api/v1/pending-transactions/{pending['id']}/confirm",
        headers=headers_a,
        json={"date": "2026-11-26T00:00:00", "amount": -1299.0},
    )
    assert confirm_res.status_code == 200, confirm_res.text
    tx = confirm_res.json()
    assert tx["amount"] == -1299.0
    assert tx["date"].startswith("2026-11-26")

    # Balance now reflects the confirmed transaction and clears pending totals
    bal_after = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/balance", headers=headers_a).json()
    assert bal_after["balance"] == -1299.0
    assert bal_after["pending_amount"] == 0.0
    assert bal_after["pending_count"] == 0
    assert bal_after["available_balance"] == -1299.0
    assert bal_after["transaction_count"] == 1

    # Pending list is now empty; double-confirming is rejected
    assert client.get("/api/v1/pending-transactions", headers=headers_a).json() == []
    assert client.post(
        f"/api/v1/pending-transactions/{pending['id']}/confirm",
        headers=headers_a,
        json={},
    ).status_code == 400

    # Two in-app notifications exist (created + confirmed)
    notif_list = client.get("/api/v1/notifications", headers=headers_a).json()
    assert notif_list["unread_count"] == 2
    assert len(notif_list["items"]) == 2
    assert client.get("/api/v1/notifications", headers=headers_b).json()["items"] == []

    # Mark one read, then mark all read, then delete
    first_id = notif_list["items"][0]["id"]
    assert client.put(f"/api/v1/notifications/{first_id}/read", headers=headers_b).status_code == 404
    read_res = client.put(f"/api/v1/notifications/{first_id}/read", headers=headers_a)
    assert read_res.status_code == 200
    assert read_res.json()["is_read"] is True
    assert client.get("/api/v1/notifications", headers=headers_a).json()["unread_count"] == 1

    read_all = client.post("/api/v1/notifications/read-all", headers=headers_a)
    assert read_all.status_code == 200
    assert read_all.json()["updated_count"] == 1
    assert client.get("/api/v1/notifications", headers=headers_a).json()["unread_count"] == 0

    del_res = client.delete(f"/api/v1/notifications/{first_id}", headers=headers_a)
    assert del_res.status_code == 200
    remaining, = client.get("/api/v1/notifications", headers=headers_a).json()["items"]

    # Clear all stays inside the account and keeps what arrived after the list was loaded
    clear = lambda headers, up_to: client.delete(f"/api/v1/notifications?up_to={up_to}", headers=headers).json()
    assert clear(headers_b, remaining["id"]) == {"deleted_count": 0}
    assert clear(headers_a, remaining["id"] - 1) == {"deleted_count": 0}
    assert clear(headers_a, remaining["id"]) == {"deleted_count": 1}
    assert client.get("/api/v1/notifications", headers=headers_a).json() == {"items": [], "unread_count": 0}


def test_recurring_rule_idempotent_runs_pause_stop_and_history_preservation(client, user_a, user_b):
    headers_a, pb_a = user_a
    headers_b, _ = user_b

    # Create an initial transaction on 2026-01-15 and attach a monthly rule
    tx_res = client.post(
        f"/api/v1/piggy-banks/{pb_a['id']}/transactions",
        headers=headers_a,
        json={
            "amount": -500.0,
            "type": "expense",
            "category": "Software",
            "description": "Cloud Plan",
            "date": "2026-01-15T00:00:00",
        },
    )
    assert tx_res.status_code == 200
    initial_tx = tx_res.json()

    # Attach rule starting 2026-01-15 with end_date 2026-04-15 (using future-safe as_of testing)
    rule_res = client.post(
        "/api/v1/recurring",
        headers=headers_a,
        json={
            "piggy_bank_id": pb_a["id"],
            "amount": -500.0,
            "type": "expense",
            "category": "Software",
            "description": "Cloud Plan",
            "frequency": "monthly",
            "interval": 1,
            "start_date": "2026-01-15",
            "end_date": "2026-04-15",
            "initial_transaction_id": initial_tx["id"],
        },
    )
    assert rule_res.status_code == 200, rule_res.text
    rule = rule_res.json()
    # Because today is 2026-11-20 in the test environment or later, Jan..Apr are all <= today
    # so Feb, Mar, Apr should have been posted automatically (total 4 occurrences: Jan + Feb + Mar + Apr)
    # and the rule should now be 'stopped' because end_date 2026-04-15 was reached!
    txs = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/transactions", headers=headers_a).json()
    assert len(txs) == 4
    assert sorted(tx["date"][:10] for tx in txs) == [
        "2026-01-15",
        "2026-02-15",
        "2026-03-15",
        "2026-04-15",
    ]
    assert all(tx["recurring_rule_id"] == rule["id"] for tx in txs)
    assert rule["status"] == "stopped"
    assert rule["execution_count"] == 4

    # Re-running due rules must be strictly idempotent (0 duplicates!)
    rerun = client.post("/api/v1/recurring/run-due", headers=headers_a, json={"as_of": "2026-12-31"})
    assert rerun.status_code == 200
    assert rerun.json()["posted_count"] == 0
    assert len(client.get(f"/api/v1/piggy-banks/{pb_a['id']}/transactions", headers=headers_a).json()) == 4

    # Create a future rule (2099-01-01) so we can test pause, stop, and explicit as_of
    future_rule = client.post(
        "/api/v1/recurring",
        headers=headers_a,
        json={
            "piggy_bank_id": pb_a["id"],
            "amount": -200.0,
            "type": "expense",
            "category": "Utilities",
            "description": "Future Mobile Plan",
            "frequency": "monthly",
            "interval": 1,
            "start_date": "2099-01-01",
        },
    ).json()
    assert future_rule["status"] == "active"
    assert future_rule["execution_count"] == 0

    # Cross-user isolation on recurring rules
    assert client.put(
        f"/api/v1/recurring/{future_rule['id']}",
        headers=headers_b,
        json={"status": "paused"},
    ).status_code == 404
    assert client.delete(f"/api/v1/recurring/{future_rule['id']}", headers=headers_b).status_code == 404

    # Run as of 2099-02-01 -> posts Jan and Feb (2 transactions)
    run1 = client.post("/api/v1/recurring/run-due", headers=headers_a, json={"as_of": "2099-02-01"}).json()
    assert run1["posted_count"] == 2

    # Idempotent rerun as of 2099-02-01 -> posts 0
    run2 = client.post("/api/v1/recurring/run-due", headers=headers_a, json={"as_of": "2099-02-01"}).json()
    assert run2["posted_count"] == 0

    # Pause the rule -> running as of 2099-05-01 must post 0 while keeping the 2 historical entries
    paused = client.put(
        f"/api/v1/recurring/{future_rule['id']}",
        headers=headers_a,
        json={"status": "paused"},
    )
    assert paused.status_code == 200
    assert paused.json()["status"] == "paused"
    run3 = client.post("/api/v1/recurring/run-due", headers=headers_a, json={"as_of": "2099-05-01"}).json()
    assert run3["posted_count"] == 0

    # Only stopped schedules can be archived. Restore keeps them stopped.
    path = f"/api/v1/recurring/{future_rule['id']}"
    assert client.put(path, headers=headers_b, json={"status": "archived"}).status_code == 404
    assert client.put(path, headers=headers_a, json={"status": "archived"}).status_code == 409
    assert client.put(path, headers=headers_a, json={"status": "active"}).status_code == 200
    assert client.put(path, headers=headers_a, json={"status": "archived"}).status_code == 409
    assert client.put(path, headers=headers_a, json={"status": "stopped"}).status_code == 200
    archived = client.put(path, headers=headers_a, json={"status": "archived"}).json()
    assert archived["status"] == "archived"
    assert archived["execution_count"] == 2
    for status in ("active", "paused"):
        assert client.put(path, headers=headers_a, json={"status": status}).status_code == 409
    for status in ("archived", "stopped"):
        if status == "stopped":
            assert client.put(path, headers=headers_a, json={"status": status}).status_code == 200
        due = client.post("/api/v1/recurring/run-due", headers=headers_a, json={"as_of": "2099-05-01"})
        assert due.json()["posted_count"] == 0
        rules = client.get("/api/v1/recurring", headers=headers_a).json()
        assert next(r for r in rules if r["id"] == future_rule["id"])["status"] == status
        history = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/transactions", headers=headers_a).json()
        assert sum(tx["recurring_rule_id"] == future_rule["id"] for tx in history) == 2

    # Delete the rule -> historical transactions remain intact with recurring_rule_id cleared
    del_rule = client.delete(f"/api/v1/recurring/{future_rule['id']}", headers=headers_a)
    assert del_rule.status_code == 200
    all_txs = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/transactions", headers=headers_a).json()
    future_txs = [tx for tx in all_txs if tx["description"] == "Future Mobile Plan"]
    assert len(future_txs) == 2
    assert all(tx["recurring_rule_id"] is None for tx in future_txs)


def test_available_balance_with_multiple_pending_and_transfers(client, user_a, user_b):
    headers_a, pb1 = user_a
    headers_b, pb_b = user_b

    pb2 = client.post(
        "/api/v1/piggy-banks",
        headers=headers_a,
        json={"name": "CashReserve", "currency": "NTD"},
    ).json()

    # Settled ledger: income + PiggyBank transfer + external bank transfers
    client.post(
        f"/api/v1/piggy-banks/{pb1['id']}/transactions",
        headers=headers_a,
        json={"amount": 1000.0, "type": "income", "category": "Salary", "description": "Payday"},
    )
    client.post(
        "/api/v1/transfers",
        headers=headers_a,
        json={"source_piggy_bank_id": pb1["id"], "target_piggy_bank_id": pb2["id"], "amount": 300.0},
    )
    client.post(
        f"/api/v1/piggy-banks/{pb1['id']}/transactions",
        headers=headers_a,
        json={"amount": -50.0, "type": "transfer_out", "category": "Others", "description": "External send"},
    )
    client.post(
        f"/api/v1/piggy-banks/{pb2['id']}/transactions",
        headers=headers_a,
        json={"amount": 25.0, "type": "transfer_in", "category": "Others", "description": "External receive"},
    )
    # pb1 settled = 1000 - 300 - 50 = 650.0; pb2 settled = 300 + 25 = 325.0

    # Stage multiple pending items on pb1 (including cent-exact 0.1 + 0.2) and one on user_b
    p_exp = client.post(
        "/api/v1/pending-transactions",
        headers=headers_a,
        json={"piggy_bank_id": pb1["id"], "amount": -100.1, "type": "expense", "description": "Bill 1"},
    ).json()
    p_exp2 = client.post(
        "/api/v1/pending-transactions",
        headers=headers_a,
        json={"piggy_bank_id": pb1["id"], "amount": -0.2, "type": "expense", "description": "Fee"},
    ).json()
    p_ref = client.post(
        "/api/v1/pending-transactions",
        headers=headers_a,
        json={"piggy_bank_id": pb1["id"], "amount": 40.3, "type": "income", "description": "Refund"},
    ).json()
    client.post(
        "/api/v1/pending-transactions",
        headers=headers_b,
        json={"piggy_bank_id": pb_b["id"], "amount": -999.0, "type": "expense", "description": "Other user"},
    )

    bal1 = client.get(f"/api/v1/piggy-banks/{pb1['id']}/balance", headers=headers_a).json()
    assert bal1["balance"] == 650.0
    assert bal1["pending_amount"] == -60.0
    assert bal1["pending_count"] == 3
    assert bal1["available_balance"] == 590.0

    bal2 = client.get(f"/api/v1/piggy-banks/{pb2['id']}/balance", headers=headers_a).json()
    assert bal2["balance"] == 325.0
    assert bal2["pending_amount"] == 0.0
    assert bal2["pending_count"] == 0
    assert bal2["available_balance"] == 325.0

    # Reassign one pending item from pb1 to pb2
    move_res = client.put(
        f"/api/v1/pending-transactions/{p_exp['id']}",
        headers=headers_a,
        json={"piggy_bank_id": pb2["id"]},
    )
    assert move_res.status_code == 200

    bal1_moved = client.get(f"/api/v1/piggy-banks/{pb1['id']}/balance", headers=headers_a).json()
    assert bal1_moved["balance"] == 650.0
    assert bal1_moved["pending_amount"] == 40.1
    assert bal1_moved["pending_count"] == 2
    assert bal1_moved["available_balance"] == 690.1

    bal2_moved = client.get(f"/api/v1/piggy-banks/{pb2['id']}/balance", headers=headers_a).json()
    assert bal2_moved["balance"] == 325.0
    assert bal2_moved["pending_amount"] == -100.1
    assert bal2_moved["pending_count"] == 1
    assert bal2_moved["available_balance"] == 224.9

    # Delete a pending item and confirm Available Balance adjusts without touching settled balance
    assert client.delete(f"/api/v1/pending-transactions/{p_exp2['id']}", headers=headers_a).status_code == 200
    assert client.delete(f"/api/v1/pending-transactions/{p_ref['id']}", headers=headers_a).status_code == 200

    bal1_cleared = client.get(f"/api/v1/piggy-banks/{pb1['id']}/balance", headers=headers_a).json()
    assert bal1_cleared["balance"] == 650.0
    assert bal1_cleared["pending_amount"] == 0.0
    assert bal1_cleared["pending_count"] == 0
    assert bal1_cleared["available_balance"] == 650.0


def test_convert_transaction_to_pending_and_reject_invalid(client, user_a, user_b):
    headers_a, pb_a = user_a
    headers_b, _ = user_b

    pb2 = client.post(
        "/api/v1/piggy-banks",
        headers=headers_a,
        json={"name": "Savings", "currency": "NTD"},
    ).json()

    # Seed a settled expense and an external bank transfer_out
    exp_tx = client.post(
        f"/api/v1/piggy-banks/{pb_a['id']}/transactions",
        headers=headers_a,
        json={
            "amount": -250.0,
            "type": "expense",
            "category": "Food",
            "description": "Dinner",
            "date": "2099-02-01T00:00:00",
        },
    ).json()
    ext_tx = client.post(
        f"/api/v1/piggy-banks/{pb_a['id']}/transactions",
        headers=headers_a,
        json={
            "amount": -100.0,
            "type": "transfer_out",
            "category": "Others",
            "description": "Wire out",
            "date": "2099-02-02T00:00:00",
        },
    ).json()
    # Create a PiggyBank transfer (must be rejected for conversion)
    xfer = client.post(
        "/api/v1/transfers",
        headers=headers_a,
        json={
            "source_piggy_bank_id": pb_a["id"],
            "target_piggy_bank_id": pb2["id"],
            "amount": 50.0,
            "description": "Internal move",
            "date": "2099-02-03T00:00:00",
        },
    ).json()
    xfer_debit_id, xfer_credit_id = xfer["entry_ids"]

    # Cross-user isolation
    assert client.post(
        f"/api/v1/transactions/{exp_tx['id']}/convert-to-pending",
        headers=headers_b,
        json={},
    ).status_code == 404

    # Reject PiggyBank transfer conversion and keep both transfer legs intact
    reject_xfer = client.post(
        f"/api/v1/transactions/{xfer_debit_id}/convert-to-pending",
        headers=headers_a,
        json={},
    )
    assert reject_xfer.status_code == 400
    assert client.get(f"/api/v1/transactions/{xfer_debit_id}", headers=headers_a).status_code == 200
    assert client.get(f"/api/v1/transactions/{xfer_credit_id}", headers=headers_a).status_code == 200

    # Reject mismatched external transfer direction
    bad_dir = client.post(
        f"/api/v1/transactions/{ext_tx['id']}/convert-to-pending",
        headers=headers_a,
        json={"amount": 100.0, "type": "transfer_out"},
    )
    assert bad_dir.status_code == 400

    # Convert settled expense to pending with edited amount, category, description, and undecided date
    conv_exp = client.post(
        f"/api/v1/transactions/{exp_tx['id']}/convert-to-pending",
        headers=headers_a,
        json={
            "amount": -275.0,
            "type": "expense",
            "category": "Entertainment",
            "description": "Group dinner (unsettled)",
            "expected_date": None,
        },
    )
    assert conv_exp.status_code == 200, conv_exp.text
    pending_exp = conv_exp.json()
    assert pending_exp["status"] == "pending"
    assert pending_exp["amount"] == -275.0
    assert pending_exp["category"] == "Entertainment"
    assert pending_exp["description"] == "Group dinner (unsettled)"
    assert pending_exp["expected_date"] is None
    assert pending_exp["piggy_bank_name"] == "CardBank"

    # Settled transaction no longer exists
    assert client.get(f"/api/v1/transactions/{exp_tx['id']}", headers=headers_a).status_code == 404

    # Convert bank transfer_out to pending keeping/editing expected_date
    conv_ext = client.post(
        f"/api/v1/transactions/{ext_tx['id']}/convert-to-pending",
        headers=headers_a,
        json={
            "amount": -120.0,
            "type": "transfer_out",
            "expected_date": "2099-02-10",
        },
    )
    assert conv_ext.status_code == 200, conv_ext.text
    assert conv_ext.json()["type"] == "transfer_out"
    assert conv_ext.json()["expected_date"] == "2099-02-10"

    # Settled balance only has the -50 transfer; pending reflects -275 + -120 = -395
    bal = client.get(f"/api/v1/piggy-banks/{pb_a['id']}/balance", headers=headers_a).json()
    assert bal["balance"] == -50.0
    assert bal["pending_amount"] == -395.0
    assert bal["pending_count"] == 2
    assert bal["available_balance"] == -445.0

    # Notification created for moved entry
    notif_titles = [
        item["title"]
        for item in client.get("/api/v1/notifications", headers=headers_a).json()["items"]
    ]
    assert any("Moved to Pending Cart: Group dinner (unsettled)" in t for t in notif_titles)


def test_convert_transaction_to_recurring_and_then_to_pending(client, user_a, user_b):
    headers_a, pb_a = user_a
    headers_b, _ = user_b

    pb2 = client.post(
        "/api/v1/piggy-banks",
        headers=headers_a,
        json={"name": "VaultBank", "currency": "NTD"},
    ).json()

    tx = client.post(
        f"/api/v1/piggy-banks/{pb_a['id']}/transactions",
        headers=headers_a,
        json={
            "amount": -500.0,
            "type": "expense",
            "category": "Others",
            "description": "Gym",
            "date": "2099-01-15T00:00:00",
        },
    ).json()
    xfer = client.post(
        "/api/v1/transfers",
        headers=headers_a,
        json={
            "source_piggy_bank_id": pb_a["id"],
            "target_piggy_bank_id": pb2["id"],
            "amount": 100.0,
            "date": "2099-01-15T00:00:00",
        },
    ).json()

    # Cross-user isolation & PiggyBank transfer rejection
    assert client.post(
        f"/api/v1/transactions/{tx['id']}/convert-to-recurring",
        headers=headers_b,
        json={"frequency": "monthly", "interval": 1},
    ).status_code == 404
    assert client.post(
        f"/api/v1/transactions/{xfer['entry_ids'][0]}/convert-to-recurring",
        headers=headers_a,
        json={"frequency": "monthly", "interval": 1},
    ).status_code == 400

    # Convert single transaction to recurring with edited fields and end_date
    conv_res = client.post(
        f"/api/v1/transactions/{tx['id']}/convert-to-recurring",
        headers=headers_a,
        json={
            "amount": -550.0,
            "type": "expense",
            "category": "Health",
            "description": "Gym Membership",
            "date": "2099-01-15T00:00:00",
            "frequency": "monthly",
            "interval": 1,
            "end_date": "2099-03-15",
        },
    )
    assert conv_res.status_code == 200, conv_res.text
    rule = conv_res.json()
    assert rule["amount"] == -550.0
    assert rule["category"] == "Health"
    assert rule["description"] == "Gym Membership"
    assert rule["start_date"] == "2099-01-15"
    assert rule["next_run_date"] == "2099-02-15"
    assert rule["end_date"] == "2099-03-15"
    assert rule["execution_count"] == 1

    # Original transaction is updated in-place and linked to the rule (not double-posted)
    updated_tx = client.get(f"/api/v1/transactions/{tx['id']}", headers=headers_a).json()
    assert updated_tx["amount"] == -550.0
    assert updated_tx["recurring_rule_id"] == rule["id"]

    # Reject converting an already-recurring transaction
    assert client.post(
        f"/api/v1/transactions/{tx['id']}/convert-to-recurring",
        headers=headers_a,
        json={"frequency": "monthly", "interval": 1},
    ).status_code == 400

    # Running due up to 2099-02-20 posts only the 2099-02-15 occurrence
    run_res = client.post(
        "/api/v1/recurring/run-due",
        headers=headers_a,
        json={"as_of": "2099-02-20"},
    ).json()
    assert run_res["posted_count"] == 1
    second_tx_id = run_res["transaction_ids"][0]

    # Converting a recurring-linked transaction to pending succeeds and keeps the rule intact
    move_res = client.post(
        f"/api/v1/transactions/{second_tx_id}/convert-to-pending",
        headers=headers_a,
        json={"expected_date": "2099-02-18"},
    )
    assert move_res.status_code == 200, move_res.text
    assert move_res.json()["expected_date"] == "2099-02-18"
    assert client.get(f"/api/v1/transactions/{second_tx_id}", headers=headers_a).status_code == 404
    rules_after = client.get("/api/v1/recurring", headers=headers_a).json()
    assert any(r["id"] == rule["id"] for r in rules_after)


def test_cross_currency_recurring_stages_pending_and_snapshots_confirmed_amount(client):
    headers = _register_and_login(client, "fx_rec", "fx_rec@example.com")
    sgd = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "UOB", "currency": "SGD"}).json()
    # New accounts start with 1 SGD = 24.00 NTD.
    create = client.post("/api/v1/recurring", headers=headers, json={
        "piggy_bank_id": sgd["id"], "amount": -1000, "currency": "NTD", "type": "expense",
        "category": "Insurance", "description": "Insurance", "frequency": "monthly",
        "start_date": "2026-10-05", "end_date": "2026-11-30",
    })
    assert create.status_code == 200, create.text
    rule = create.json()
    assert rule["currency"] == "NTD" and rule["piggy_bank_currency"] == "SGD"
    assert rule["estimated_amount"] == -41.67

    # Due occurrences go to the Pending Cart, never straight to the ledger.
    client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": "2026-11-30"})
    assert client.get(f"/api/v1/piggy-banks/{sgd['id']}/transactions", headers=headers).json() == []
    pending = client.get("/api/v1/pending-transactions", headers=headers).json()
    assert sorted(p["expected_date"] for p in pending) == ["2026-10-05", "2026-11-05"]
    first = next(p for p in pending if p["expected_date"] == "2026-10-05")
    assert (first["amount"], first["original_amount"], first["original_currency"]) == (-41.67, -1000.0, "NTD")
    assert first["recurring_rule_id"] == rule["id"]
    # Running again never stages the same occurrence twice.
    client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": "2026-11-30"})
    assert len(client.get("/api/v1/pending-transactions", headers=headers).json()) == 2

    # The sign must match the original charge.
    bad = client.post(f"/api/v1/pending-transactions/{first['id']}/confirm", headers=headers, json={"amount": 41.5})
    assert bad.status_code == 400

    # The owner enters the SGD amount the bank actually charged.
    tx = client.post(f"/api/v1/pending-transactions/{first['id']}/confirm", headers=headers, json={"amount": -41.5}).json()
    assert (tx["amount"], tx["original_amount"], tx["original_currency"]) == (-41.5, -1000.0, "NTD")
    assert tx["recurring_rule_id"] == rule["id"]

    # Editing the rate later changes estimates only, never the posted transaction.
    client.put("/api/v1/auth/me/rates/SGD", headers=headers, json={"rate_to_ntd": 20})
    rules = client.get("/api/v1/recurring", headers=headers).json()
    assert rules[0]["estimated_amount"] == -50.0
    assert rules[0]["execution_count"] == 2
    ledger = client.get(f"/api/v1/piggy-banks/{sgd['id']}/transactions", headers=headers).json()
    assert [(t["amount"], t["original_amount"]) for t in ledger] == [(-41.5, -1000.0)]
    balance = client.get(f"/api/v1/piggy-banks/{sgd['id']}/balance", headers=headers).json()
    assert balance["balance"] == -41.5

    # Deleting the other staged occurrence skips it for good.
    second = next(p for p in pending if p["expected_date"] == "2026-11-05")
    assert client.delete(f"/api/v1/pending-transactions/{second['id']}", headers=headers).status_code == 200
    client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": "2026-11-30"})
    assert client.get("/api/v1/pending-transactions", headers=headers).json() == []


def test_same_currency_recurring_still_posts_directly_and_rejects_initial_tx_for_cross_currency(client):
    headers = _register_and_login(client, "fx_same", "fx_same@example.com")
    sgd = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "UOB", "currency": "SGD"}).json()
    rule = client.post("/api/v1/recurring", headers=headers, json={
        "piggy_bank_id": sgd["id"], "amount": -15, "currency": "SGD", "type": "expense",
        "frequency": "monthly", "start_date": "2026-11-01", "end_date": "2026-11-30",
    }).json()
    assert rule["currency"] == "SGD" and rule["estimated_amount"] is None
    client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": "2026-11-30"})
    ledger = client.get(f"/api/v1/piggy-banks/{sgd['id']}/transactions", headers=headers).json()
    assert [(t["amount"], t["original_amount"]) for t in ledger] == [(-15.0, None)]

    tx = client.post(f"/api/v1/piggy-banks/{sgd['id']}/transactions", headers=headers,
                     json={"amount": -40, "type": "expense"}).json()
    res = client.post("/api/v1/recurring", headers=headers, json={
        "piggy_bank_id": sgd["id"], "amount": -1000, "currency": "NTD", "type": "expense",
        "frequency": "monthly", "start_date": "2026-12-01", "initial_transaction_id": tx["id"],
    })
    assert res.status_code == 400


def test_confirm_each_run_and_flexible_date_rules_stage_pending(client):
    headers = _register_and_login(client, "flex_rec", "flex_rec@example.com")
    sgd = client.post("/api/v1/piggy-banks", headers=headers, json={"name": "UOB", "currency": "SGD"}).json()
    base = {"piggy_bank_id": sgd["id"], "type": "expense", "frequency": "monthly", "end_date": "2026-11-30"}

    # Same currency, variable amount: staged with its own date and the rule's amount as the default.
    utility = client.post("/api/v1/recurring", headers=headers, json={
        **base, "amount": -80, "description": "Utilities", "start_date": "2026-11-15", "requires_confirmation": True,
    }).json()
    assert (utility["requires_confirmation"], utility["flexible_date"]) == (True, False)

    # Flexible date (implies confirmation) in another currency: staged on the first of the month, date left empty.
    gemini = client.post("/api/v1/recurring", headers=headers, json={
        **base, "amount": -160, "currency": "NTD", "description": "Gemini", "start_date": "2026-11-08",
        "flexible_date": True,
    }).json()
    assert (gemini["requires_confirmation"], gemini["flexible_date"]) == (True, True)

    client.post("/api/v1/recurring/run-due", headers=headers, json={"as_of": "2026-11-30"})
    assert client.get(f"/api/v1/piggy-banks/{sgd['id']}/transactions", headers=headers).json() == []
    pending = {p["description"]: p for p in client.get("/api/v1/pending-transactions", headers=headers).json()}
    assert (pending["Utilities"]["amount"], pending["Utilities"]["expected_date"], pending["Utilities"]["original_currency"]) == (-80.0, "2026-11-15", None)
    assert (pending["Gemini"]["amount"], pending["Gemini"]["expected_date"]) == (-6.67, None)
    assert pending["Gemini"]["recurring_scheduled_date"] == "2026-11-01"

    tx = client.post(f"/api/v1/pending-transactions/{pending['Gemini']['id']}/confirm", headers=headers,
                     json={"amount": -6.42, "date": "2026-11-11T00:00:00"}).json()
    assert (tx["date"][:10], tx["amount"], tx["original_amount"], tx["recurring_rule_id"]) == ("2026-11-11", -6.42, -160.0, gemini["id"])

    # Turning flexible_date on later also turns confirmation on.
    plain = client.post("/api/v1/recurring", headers=headers, json={
        **base, "amount": -5, "description": "Plain", "start_date": "2026-12-01", "end_date": None,
    }).json()
    assert plain["requires_confirmation"] is False
    updated = client.put(f"/api/v1/recurring/{plain['id']}", headers=headers, json={"flexible_date": True}).json()
    assert (updated["requires_confirmation"], updated["flexible_date"]) == (True, True)
