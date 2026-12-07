import importlib.util
from pathlib import Path

from app.core.config import LOCAL_DATA_DIR, PROJECT_ROOT, Settings


def _load_cli():
    path = Path(__file__).resolve().parents[2] / "cli.py"
    spec = importlib.util.spec_from_file_location("piggynest_cli_config_test", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_settings_default_paths(monkeypatch):
    monkeypatch.delenv("PIGGYNEST_VAULT_DIR", raising=False)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("DATA_BASE_DIR", raising=False)

    s = Settings(_env_file=None)
    expected_dir = str(LOCAL_DATA_DIR.resolve())
    assert s.VAULT_DIR == expected_dir
    assert s.DATA_BASE_DIR == expected_dir
    assert s.DATABASE_URL == f"sqlite:///{LOCAL_DATA_DIR.resolve() / 'piggynest.db'}"


def test_settings_relative_vault_dir(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("DATA_BASE_DIR", raising=False)
    monkeypatch.setenv("PIGGYNEST_VAULT_DIR", "../PiggyBank")

    s = Settings(_env_file=None)
    expected_dir = str((PROJECT_ROOT / "../PiggyBank").resolve())
    assert s.VAULT_DIR == expected_dir
    assert s.DATA_BASE_DIR == expected_dir
    assert s.DATABASE_URL == f"sqlite:///{Path(expected_dir) / 'piggynest.db'}"


def test_settings_absolute_vault_dir(monkeypatch, tmp_path):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("DATA_BASE_DIR", raising=False)
    monkeypatch.setenv("PIGGYNEST_VAULT_DIR", str(tmp_path))

    s = Settings(_env_file=None)
    assert s.VAULT_DIR == str(tmp_path.resolve())
    assert s.DATABASE_URL == f"sqlite:///{tmp_path.resolve() / 'piggynest.db'}"


def test_settings_explicit_database_url_overrides_vault_dir(monkeypatch, tmp_path):
    explicit_db = tmp_path / "explicit.db"
    monkeypatch.setenv("PIGGYNEST_VAULT_DIR", "../PiggyBank")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{explicit_db}")

    s = Settings(_env_file=None)
    assert s.VAULT_DIR == str((PROJECT_ROOT / "../PiggyBank").resolve())
    assert s.DATABASE_URL == f"sqlite:///{explicit_db}"


def test_cli_resolve_local_db_path_env_and_dotenv(monkeypatch, tmp_path):
    cli = _load_cli()
    env_file = tmp_path / ".env"
    env_file.write_text('PIGGYNEST_VAULT_DIR="../MyVault"\n', encoding="utf-8")

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PIGGYNEST_VAULT_DIR", raising=False)
    assert cli._resolve_local_db_path(str(env_file)) == str((PROJECT_ROOT / "../MyVault/piggynest.db").resolve())

    # Env var overrides .env
    monkeypatch.setenv("PIGGYNEST_VAULT_DIR", str(tmp_path / "env_vault"))
    assert cli._resolve_local_db_path(str(env_file)) == str((tmp_path / "env_vault/piggynest.db").resolve())

    # Explicit DATABASE_URL overrides PIGGYNEST_VAULT_DIR
    custom_db = tmp_path / "override.db"
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{custom_db}")
    assert cli._resolve_local_db_path(str(env_file)) == str(custom_db.resolve())

    # Default when neither env nor .env provides a setting
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PIGGYNEST_VAULT_DIR", raising=False)
    assert cli._resolve_local_db_path(str(tmp_path / "missing.env")) == str((PROJECT_ROOT / "data/piggynest.db").resolve())
