"""Tests for Alembic schema migrations and pre-Alembic SQLite bridging."""

from alembic import command
import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from app.db.migrations import _build_alembic_config, run_migrations

HEAD_REVISION = "0018_category_counts_in_totals"


EXPECTED_TABLES = {
    "users",
    "piggy_banks",
    "transactions",
    "categories",
    "currency_rates",
    "market_rates",
    "recovery_challenges",
    "pending_transactions",
    "notifications",
    "recurring_rules",
    "recurring_executions",
    "recurring_rule_accounts",
    "monthly_plans",
    "plan_allocations",
    "finance_notes",
    "savings_goals",
    "goal_changes",
    "alembic_version",
}


def test_run_migrations_on_fresh_database(tmp_path):
    db_path = tmp_path / "fresh.db"
    engine = create_engine(f"sqlite:///{db_path}")

    run_migrations(engine)
    # Second invocation must be idempotent
    run_migrations(engine)

    tables = set(inspect(engine).get_table_names())
    assert EXPECTED_TABLES.issubset(tables)

    with engine.connect() as conn:
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
    assert version == HEAD_REVISION
    pb_cols = {col["name"] for col in inspect(engine).get_columns("piggy_banks")}
    assert "is_pinned" in pb_cols
    user_cols = {col["name"] for col in inspect(engine).get_columns("users")}
    assert {"monthly_planning_enabled", "finance_notes_enabled"}.issubset(user_cols)
    engine.dispose()


def test_run_migrations_bridges_pre_alembic_database_without_data_loss(tmp_path):
    db_path = tmp_path / "legacy.db"
    engine = create_engine(f"sqlite:///{db_path}")

    # Simulate an older pre-Alembic database missing newer columns and using float amount
    with engine.begin() as conn:
        conn.exec_driver_sql(
            """
            CREATE TABLE users (
                id INTEGER PRIMARY KEY,
                username VARCHAR(255) NOT NULL UNIQUE,
                email VARCHAR(255) NOT NULL UNIQUE,
                hashed_password VARCHAR(255) NOT NULL,
                is_active BOOLEAN DEFAULT 1,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.exec_driver_sql(
            """
            CREATE TABLE piggy_banks (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                name VARCHAR(50) NOT NULL,
                currency VARCHAR(10) NOT NULL DEFAULT 'NTD'
            )
            """
        )
        conn.exec_driver_sql(
            """
            CREATE TABLE transactions (
                id INTEGER PRIMARY KEY,
                piggy_bank_id INTEGER NOT NULL,
                amount FLOAT NOT NULL,
                type VARCHAR(50) NOT NULL DEFAULT 'expense',
                category VARCHAR(100),
                description VARCHAR(255),
                date DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'alice', 'alice@example.com', 'hash')"
        )
        conn.exec_driver_sql(
            "INSERT INTO piggy_banks (id, user_id, name, currency) VALUES (1, 1, 'Wallet', 'NTD')"
        )
        conn.exec_driver_sql(
            "INSERT INTO transactions (id, piggy_bank_id, amount, type, category, description) "
            "VALUES (1, 1, -12.34, 'expense', 'Food', 'Lunch')"
        )

    run_migrations(engine)

    inspector = inspect(engine)
    assert EXPECTED_TABLES.issubset(set(inspector.get_table_names()))

    user_cols = {col["name"] for col in inspector.get_columns("users")}
    assert {"token_version", "transactions_per_page", "date_format", "display_currency", "net_worth_hidden"}.issubset(
        user_cols
    )

    tx_cols = {col["name"] for col in inspector.get_columns("transactions")}
    assert "amount_minor" in tx_cols
    assert "transfer_group_id" in tx_cols
    assert "amount" not in tx_cols

    with engine.connect() as conn:
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one()
        row = conn.execute(text("SELECT amount_minor, description FROM transactions WHERE id = 1")).one()

    assert version == HEAD_REVISION
    assert row == (-1234, "Lunch")
    pb_cols = {col["name"] for col in inspector.get_columns("piggy_banks")}
    assert "is_pinned" in pb_cols
    engine.dispose()


def test_alembic_downgrade_and_reupgrade(tmp_path):
    db_path = tmp_path / "roundtrip.db"
    engine = create_engine(f"sqlite:///{db_path}")

    run_migrations(engine)
    cfg = _build_alembic_config(engine)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "base")

    tables_after_downgrade = set(inspect(engine).get_table_names())
    assert "users" not in tables_after_downgrade
    assert "transactions" not in tables_after_downgrade

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")

    assert EXPECTED_TABLES.issubset(set(inspect(engine).get_table_names()))
    engine.dispose()


def test_0005_folds_savings_target_into_allocation_and_round_trips(tmp_path):
    db_path = tmp_path / "plan0005.db"
    engine = create_engine(f"sqlite:///{db_path}")
    cfg = _build_alembic_config(engine)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0004_planning_and_notes")
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')"
        )
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES (2, 'b', 'b@example.com', 'h')"
        )
        conn.exec_driver_sql(
            "INSERT INTO monthly_plans (id, user_id, income_mode, savings_target_pct, created_at) "
            "VALUES (1, 1, 'actual', 25, '2026-12-11 23:00:00')"
        )
        conn.exec_driver_sql(
            "INSERT INTO monthly_plans (id, user_id, income_mode, savings_target_pct) VALUES (2, 2, 'actual', 0)"
        )
        conn.exec_driver_sql(
            "INSERT INTO plan_allocations (plan_id, name, percentage, categories_json, sort_order) "
            "VALUES (1, 'Essentials', 50, '[\"Food\"]', 0)"
        )

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")

    with engine.connect() as conn:
        plans = conn.execute(text("SELECT id, name, period, start_date FROM monthly_plans ORDER BY id")).fetchall()
        items = conn.execute(
            text("SELECT plan_id, name, percentage, amount_minor, sort_order FROM plan_allocations ORDER BY plan_id, sort_order")
        ).fetchall()
    assert [tuple(row[:3]) for row in plans] == [(1, "My Plan", "monthly"), (2, "My Plan", "monthly")]
    assert str(plans[0][3]) == "2026-12-01"
    assert all(str(row[3]).endswith("-01") for row in plans)
    assert [(r[0], r[1], float(r[2]), r[3], r[4]) for r in items] == [
        (1, "Savings", 25.0, None, 0),
        (1, "Essentials", 50.0, None, 1),
    ]
    plan_cols = {col["name"] for col in inspect(engine).get_columns("monthly_plans")}
    assert "savings_target_pct" not in plan_cols

    # The schema now allows a second plan for the same user.
    with engine.begin() as conn:
        conn.exec_driver_sql("INSERT INTO monthly_plans (user_id, name, start_date) VALUES (1, 'Second', '2027-01-01')")
        conn.exec_driver_sql("DELETE FROM monthly_plans WHERE name = 'Second'")

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "0004_planning_and_notes")

    with engine.connect() as conn:
        restored = conn.execute(text("SELECT id, savings_target_pct FROM monthly_plans ORDER BY id")).fetchall()
        names = conn.execute(text("SELECT name FROM plan_allocations ORDER BY sort_order")).scalars().all()
    assert [(r[0], float(r[1])) for r in restored] == [(1, 25.0), (2, 0.0)]
    assert names == ["Essentials"]
    engine.dispose()


def test_0006_items_take_plan_period_and_default_to_caps(tmp_path):
    db_path = tmp_path / "plan0006.db"
    engine = create_engine(f"sqlite:///{db_path}")
    cfg = _build_alembic_config(engine)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0005_plan_period_start_amounts")
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')"
        )
        conn.exec_driver_sql(
            "INSERT INTO monthly_plans (id, user_id, name, period, start_date, income_mode) "
            "VALUES (1, 1, 'My Plan', 'weekly', '2026-12-07', 'actual')"
        )
        conn.exec_driver_sql(
            "INSERT INTO plan_allocations (plan_id, name, percentage, categories_json, sort_order) "
            "VALUES (1, 'Food', 20, '[\"Food\"]', 0)"
        )

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")

    with engine.connect() as conn:
        row = conn.execute(
            text("SELECT name, kind, period, piggy_bank_ids_json, categories_json FROM plan_allocations")
        ).one()
    assert tuple(row) == ("Food", "cap", "weekly", "[]", '["Food"]')

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "0005_plan_period_start_amounts")

    item_cols = {col["name"] for col in inspect(engine).get_columns("plan_allocations")}
    assert {"kind", "period", "piggy_bank_ids_json"}.isdisjoint(item_cols)
    engine.dispose()


def test_migration_0007_plan_is_active_upgrade_constraint_and_downgrade(tmp_path):
    db_path = tmp_path / "plan0007.db"
    engine = create_engine(f"sqlite:///{db_path}")
    cfg = _build_alembic_config(engine)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0006_plan_item_kind_period_banks")
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES "
            "(1, 'a', 'a@example.com', 'h'), (2, 'b', 'b@example.com', 'h')"
        )
        conn.exec_driver_sql(
            "INSERT INTO monthly_plans (id, user_id, name, period, start_date, income_mode) VALUES "
            "(1, 1, 'First', 'monthly', '2026-12-01', 'actual'), "
            "(2, 1, 'Second', 'weekly', '2026-12-07', 'actual'), "
            "(3, 2, 'Other', 'monthly', '2026-12-01', 'actual')"
        )

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")

    with engine.connect() as conn:
        rows = conn.execute(text("SELECT id, is_active FROM monthly_plans ORDER BY id")).fetchall()
    assert [(r[0], bool(r[1])) for r in rows] == [(1, True), (2, False), (3, True)]

    # Partial unique index prevents activating a second plan for user 1 while plan 1 is active
    with pytest.raises(IntegrityError):
        with engine.begin() as conn:
            conn.exec_driver_sql("UPDATE monthly_plans SET is_active = 1 WHERE id = 2")

    # Disabling all plans for user 1 succeeds
    with engine.begin() as conn:
        conn.exec_driver_sql("UPDATE monthly_plans SET is_active = 0 WHERE user_id = 1")
    with engine.connect() as conn:
        user1_rows = conn.execute(text("SELECT id, is_active FROM monthly_plans WHERE user_id = 1 ORDER BY id")).fetchall()
    assert [(r[0], bool(r[1])) for r in user1_rows] == [(1, False), (2, False)]

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "0006_plan_item_kind_period_banks")

    plan_cols = {col["name"] for col in inspect(engine).get_columns("monthly_plans")}
    assert "is_active" not in plan_cols
    engine.dispose()


def test_migration_0008_cross_currency_columns_keep_existing_rows_and_downgrade(tmp_path):
    db_path = tmp_path / "fx0008.db"
    engine = create_engine(f"sqlite:///{db_path}")
    cfg = _build_alembic_config(engine)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0007_plan_is_active")
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'a', 'a@example.com', 'h')"
        )
        conn.exec_driver_sql("INSERT INTO piggy_banks (id, user_id, name, currency) VALUES (1, 1, 'UOB', 'SGD')")
        conn.exec_driver_sql(
            "INSERT INTO transactions (id, piggy_bank_id, amount_minor, type, date) "
            "VALUES (1, 1, -1234, 'expense', '2026-12-01 00:00:00')"
        )

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")

    inspector = inspect(engine)
    assert "currency" in {c["name"] for c in inspector.get_columns("recurring_rules")}
    for table in ("transactions", "pending_transactions"):
        assert {"original_amount_minor", "original_currency"}.issubset(
            {c["name"] for c in inspector.get_columns(table)}
        )
    assert "pending_transaction_id" in {c["name"] for c in inspector.get_columns("recurring_executions")}
    with engine.connect() as conn:
        row = conn.execute(text(
            "SELECT amount_minor, original_amount_minor, original_currency FROM transactions WHERE id = 1"
        )).one()
    assert tuple(row) == (-1234, None, None)

    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "0007_plan_is_active")
    inspector = inspect(engine)
    assert "original_amount_minor" not in {c["name"] for c in inspector.get_columns("transactions")}
    assert "currency" not in {c["name"] for c in inspector.get_columns("recurring_rules")}
    engine.dispose()


def test_migration_0010_marks_only_the_seeded_sgd_rate_as_default(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'rates0010.db'}")
    cfg = _build_alembic_config(engine)
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "0009_recurring_confirm_flexible")
        conn.exec_driver_sql(
            "INSERT INTO users (id, username, email, hashed_password) VALUES "
            "(1, 'a', 'a@example.com', 'h'), (2, 'b', 'b@example.com', 'h')"
        )
        conn.exec_driver_sql(
            "INSERT INTO currency_rates (user_id, currency, rate_to_ntd) VALUES "
            "(1, 'SGD', 24), (1, 'EUR', 24), (2, 'SGD', 23.5)"
        )
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, "head")
    query = text("SELECT user_id, currency, rate_to_ntd, is_default FROM currency_rates ORDER BY id")
    with engine.connect() as conn:
        assert [tuple(row) for row in conn.execute(query)] == [
            (1, "SGD", 24, 1), (1, "EUR", 24, 0), (2, "SGD", 23.5, 0),
        ]
    with engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.downgrade(cfg, "0009_recurring_confirm_flexible")
    assert "market_rates" not in inspect(engine).get_table_names()
    with engine.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM currency_rates")).scalar_one() == 3
    engine.dispose()


def test_migration_0013_turns_pockets_into_goals_and_round_trips(tmp_path):
    db_path = tmp_path / "goals.db"
    engine = create_engine(f"sqlite:///{db_path}")
    config = _build_alembic_config(engine)
    command.upgrade(config, "0012_piggy_bank_target")
    with engine.begin() as conn:
        conn.execute(text("INSERT INTO users (id, username, email, hashed_password) VALUES (1, 'g', 'g@example.com', 'x')"))
        conn.execute(text(
            "INSERT INTO piggy_banks (id, user_id, name, currency) VALUES (3, 1, 'Main', 'SGD'), (4, 1, 'Euro', 'EUR')"
        ))
        conn.execute(text(
            "INSERT INTO savings_pockets (id, user_id, piggy_bank_id, name, initial_minor, goal_minor) "
            "VALUES (5, 1, 3, 'Fund', 100, 2000000), (6, 1, 4, 'fund', 700, NULL)"
        ))
        conn.execute(text("INSERT INTO pocket_changes VALUES (9, 5, '2026-12-23', 500000)"))
        conn.execute(text(
            "INSERT INTO monthly_plans (id, user_id, start_date) VALUES (1, 1, '2027-03-01')"
        ))
        conn.execute(text(
            "INSERT INTO plan_allocations (id, plan_id, name, percentage, kind, pocket_ids_json) "
            "VALUES (1, 1, 'Save', 45, 'target', '[5]')"
        ))
        conn.execute(text(
            "INSERT INTO plan_allocations (id, plan_id, name, percentage, kind, piggy_bank_ids_json) "
            "VALUES (2, 1, 'Whole', 5, 'target', '[4]')"
        ))

    command.upgrade(config, "0013_goals")
    with engine.connect() as conn:
        assert conn.execute(text(
            "SELECT id, name, currency, initial_minor, target_minor FROM savings_goals ORDER BY id"
        )).all() == [(5, "Fund", "SGD", 100, 2000000), (6, "fund (Euro)", "EUR", 700, None)]
        assert conn.execute(text("SELECT * FROM goal_changes")).all() == [(9, 5, "2026-12-23", 500000)]
        assert conn.execute(text("SELECT kind, goal_ids_json, piggy_bank_ids_json FROM plan_allocations ORDER BY id")).all() == [
            ("goal", "[5]", "[]"), ("target", "[]", "[4]"),
        ]
    assert "savings_pockets" not in inspect(engine).get_table_names()

    command.downgrade(config, "0012_piggy_bank_target")
    with engine.connect() as conn:
        assert conn.execute(text(
            "SELECT id, piggy_bank_id, goal_minor FROM savings_pockets ORDER BY id"
        )).all() == [(5, 3, 2000000), (6, 4, None)]
        assert conn.execute(text("SELECT kind, pocket_ids_json FROM plan_allocations WHERE id = 1")).one() == ("target", "[5]")
        assert conn.execute(text("SELECT pocket_id, amount_minor FROM pocket_changes")).all() == [(5, 500000)]
    engine.dispose()
