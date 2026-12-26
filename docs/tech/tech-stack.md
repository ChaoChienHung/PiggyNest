# Technology stack

This list reflects the checked-in application manifests and imports. Versions are defined in `backend/requirements.txt` and `frontend/package.json`.

| Area | Technology | Use |
| --- | --- | --- |
| API | Python, FastAPI, Uvicorn | Versioned HTTP API and ASGI server |
| Validation and settings | Pydantic, pydantic-settings | Request/response schemas and environment configuration |
| Persistence | SQLAlchemy, SQLite | ORM models, sessions, and local database |
| Authentication | python-jose, passlib, bcrypt | JWT bearer tokens and password hashes |
| Recovery email | Python `smtplib`, `ssl`, `email` | TLS SMTP delivery for username reminders and password reset codes |
| Excel backup | openpyxl | `.xlsx` export and import |
| API tests | pytest, HTTPX/FastAPI TestClient | Isolated endpoint tests |
| Web app | React, TypeScript, React Router | UI, typing, and client-side routing |
| Build | Vite, `@vitejs/plugin-react`, npm | Development server and production bundle |
| Requests | Axios | Shared API client |
| Charts and icons | Recharts, lucide-react | Interactive charts and icons |
| Math rendering | KaTeX | Offline LaTeX formula rendering in Finance Notes |
| Styling | Custom CSS and inline SVG | Theme, responsive layout, animations, illustrations |
| Frontend checks | TypeScript compiler, ESLint | Build-time type and lint checks |

## Storage layout

All persisted application state lives in **one SQLite database (`piggynest.db`)** managed through a single SQLAlchemy `Base` (`backend/app/db/base.py`) and one linear Alembic migration chain (`backend/migrations/versions/`). Domain modules are partitioned into dedicated tables rather than separate `.db` files:

- **Accounts & recovery:** `users`, `recovery_challenges`
- **Core ledger & settings:** `piggy_banks`, `transactions`, `categories`, `currency_rates`
- **Scheduling & inbox:** `pending_transactions`, `notifications`, `recurring_rules`, `recurring_rule_accounts`, `recurring_executions`
- **Planning & notes:** `monthly_plans`, `plan_allocations`, `savings_goals`, `goal_changes`, `finance_notes`

Keeping all domain tables in one database enables native `FOREIGN KEY` / `ON DELETE CASCADE` cleanup, partial unique indexes (such as `uq_monthly_plans_one_active_per_user`), and single-transaction ACID commits across modules (including remapping PiggyBank IDs into budget targets during Excel backup import). See [single database file partitioned by tables](../design/design-decisions.md#single-database-file-partitioned-by-tables) for the design rationale.

`backend/requirements.txt` also lists `aiosqlite` and `matplotlib`; the active API uses synchronous SQLAlchemy sessions and Recharts for charts. The older CSV bookkeeping modules use pandas, but pandas is absent from the backend requirements. Review these dependencies with the legacy-code decision before removing or documenting them as supported features.

Configuration comes primarily from environment variables via `Settings` in `backend/app/core/config.py`. Its YAML loader supplies selected defaults and path settings from `config/config.yaml` if present; `backend/app/core/config.yaml` is not that default path. Prefer one documented configuration source when this is cleaned up.

Set `SECRET_KEY` to a stable, high-entropy value in the API environment for deployments. Without it, the API generates a random key at startup; existing login tokens then expire whenever the server restarts. The algorithm name is never a signing key.
