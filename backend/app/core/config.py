"""Application configuration backed by environment variables and backend/.env."""

import os
from pathlib import Path
import secrets
from typing import List, Optional

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = PROJECT_ROOT / "backend"
LOCAL_DATA_DIR = PROJECT_ROOT / "data"


class Settings(BaseSettings):
    # Project info
    PROJECT_NAME: str = "PiggyNest API"
    VERSION: str = "1.0.0"

    # API & CORS
    API_V1_PREFIX: str = "/api/v1"
    ALLOWED_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://localhost:8000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]

    # Paths & Database
    BASE_DIR: Path = PROJECT_ROOT
    PIGGYNEST_VAULT_DIR: Optional[str] = None
    VAULT_DIR: str = ""
    DATA_BASE_DIR: Optional[str] = None
    DATABASE_URL: Optional[str] = None

    @model_validator(mode="after")
    def _resolve_paths(self) -> "Settings":
        """Resolve VAULT_DIR, DATA_BASE_DIR, and default DATABASE_URL.

        An explicit DATABASE_URL always takes precedence over PIGGYNEST_VAULT_DIR
        so isolated test runs and remote DB configs are never redirected.
        """
        raw = (self.PIGGYNEST_VAULT_DIR or "").strip()
        if raw:
            expanded = Path(os.path.expanduser(raw))
            vault_path = (
                expanded.resolve()
                if expanded.is_absolute()
                else (PROJECT_ROOT / expanded).resolve()
            )
        else:
            vault_path = LOCAL_DATA_DIR.resolve()

        self.VAULT_DIR = str(vault_path)
        if not (self.DATA_BASE_DIR or "").strip():
            self.DATA_BASE_DIR = self.VAULT_DIR
        if not (self.DATABASE_URL or "").strip():
            self.DATABASE_URL = f"sqlite:///{vault_path / 'piggynest.db'}"
        return self

    # Security & JWT
    ALGORITHM: str = "HS256"
    SECRET_KEY: str = Field(default_factory=lambda: secrets.token_urlsafe(32))
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    # Account that a new browser can unlock with only its password. Without it, that is the
    # only account there is, and with several accounts everyone signs in with their email.
    UNLOCK_EMAIL: str = ""

    # Daily web exchange rates; when off, only saved rates are used
    MARKET_RATES_ENABLED: bool = True

    # Account recovery email (SMTP)
    SMTP_HOST: str = ""
    SMTP_PORT: int = 465
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # Default categories for new users
    DEFAULT_CATEGORIES: List[str] = [
        "Food",
        "Salary",
        "Transport",
        "Entertainment",
        "Others",
    ]

    model_config = SettingsConfigDict(
        env_file=str(BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore",
    )


settings = Settings()
