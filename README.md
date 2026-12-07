# PiggyNest 🐷

PiggyNest is a personal finance app for tracking money across separate PiggyBanks, such as bank accounts, cash, and transit cards. It has a FastAPI backend, a React frontend, and a local SQLite database.

## Features

- **Accounts:** Register and sign in with email. With SMTP configured, users can receive a username reminder or a code to reset a forgotten password.
- **PiggyBanks and transactions:** Keep a balance for each PiggyBank and currency. Add, categorize, and edit transactions by ID in the browser or CLI.
- **Transfers:** Move money between owned PiggyBanks with two linked transactions, or record a transfer to or from an outside account with one transaction.
- **Reports:** Compare PiggyBanks in one display currency with fixed rates, view combined charts, and inspect daily, monthly, and yearly numeric summaries.
- **Backups:** Export and import Excel backups. Import adds new PiggyBanks; it does not merge independently edited copies of an existing PiggyBank.
- **Multiple locations:** Point browser and CLI clients at one shared backend to use the same ledger from different places.

See the [feature guide](docs/specs/features-spec.md) for the implementation areas and links to each feature's detailed behavior.

## Quick start

Start the backend in one terminal:

```bash
cd backend
python3.12 -m venv venv
venv/bin/python -m pip install -r requirements.txt
venv/bin/python -m uvicorn app.main:app --reload
```

Use Python 3.12 for a new backend environment; the pinned SQLAlchemy version fails to import under Python 3.15. If `venv` already exists, run the last command with its working `venv/bin/python` instead of an `uvicorn` executable that may point to another Python version. The API runs at `http://127.0.0.1:8000`, with interactive documentation at `/docs`. Its default database is `data/piggynest.db` at the repository root; `data/` is ignored by Git.

**Private data vault (optional):** To keep `PiggyNest` public while versioning your personal `piggynest.db` in a separate **Private GitHub repository** (e.g., `../PiggyBank`), copy `backend/.env.example` to `backend/.env` (already gitignored) and set `PIGGYNEST_VAULT_DIR=../PiggyBank`. Relative paths resolve from the repository root, and an explicit `DATABASE_URL` takes precedence. See [private SQLite vault](docs/specs/data-sync-spec.md#private-sqlite-vault-piggynest_vault_dir) for single-writer Git backup rules.

Start the frontend in another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. For account recovery email, configure the backend using [`.env.example`](backend/.env.example) and the [recovery guide](docs/specs/account-recovery-spec.md). To connect from multiple locations, use the [shared backend configuration](docs/specs/data-sync-spec.md#shared-backend-configuration); a reachable backend must be deployed separately.

## CLI

Run the root CLI from the repository root using the backend virtual environment. It goes through the same FastAPI routes as the browser with feature parity across account registration/recovery, PiggyBanks & Net Worth, transactions (view/add/edit/delete with category menu and converting single edits to Pending or Recurring), same- and cross-currency PiggyBank transfers, Pending Cart, Recurring Schedules, category management, numeric reports, PNG chart export to `data/diagram/`, Settings & exchange rates, Excel backup export/import, and local DB inspection. When no local server is running, it automatically loads the local FastAPI app in-process so you do not need to start `uvicorn` first; if the local server is already running, it connects over HTTP. Its database inspector reads only the local development database.

```bash
source backend/venv/bin/activate
python3 cli.py
```

Set `PIGGYNEST_API_URL` to use a shared backend. When pointing to a remote API, the CLI strictly uses HTTP and disables both local in-process fallback and the database inspector.

## Development test account

For local manual testing, register this disposable account in a fresh database if it is not already present:

- Username: `Bob`
- Email: `bob@piggynest.test`
- Password: `BobTest2026!`

Keep manual test data under Bob. Automated tests use a separate database; these credentials are for local development only.

## Terminology

Use these terms in issues, documentation, code reviews, and import discussions:

| Term | Meaning |
| --- | --- |
| **User account** | The person who signs in with an email and owns PiggyBanks, categories, and transactions. |
| **PiggyBank** | One balance-holding ledger with one currency. It can represent a bank account, cash, or another store of money. |
| **Transaction** | One stored row in one PiggyBank. Its numeric `id` is used for edit and delete requests; its signed amount changes that PiggyBank's balance. |
| **PiggyBank transfer** | Money moved between two PiggyBanks owned by the same user. It has a debit and a credit with one shared logical transaction ID. |
| **Bank transfer** | Money moved to or from an account outside PiggyNest. It has one transaction and no paired PiggyBank transaction. |
| **Logical transaction ID** | The API's `transaction_id`: `entry:<id>` for a standalone transaction, or a shared UUID for the two sides of a PiggyBank transfer. |
| **Type and category** | `type` determines transaction behavior; `category` is a user-facing label. A legacy category alone does not establish a transfer pair. |

See [architecture](docs/specs/architecture-spec.md#transaction-identity-and-transfers) for transaction rules and [transfer repair](docs/workflows/transfer-repair-workflow.md) for older records without shared IDs.

## Repository Map

Shared folder-level map for readers and agents. It lists directory responsibilities rather than individual files so it stays useful as the repository grows; to find the docs and folders behind a specific feature, start from the feature navigation in [docs/README.md](docs/README.md).

```text
PiggyNest/
├── backend/                   # FastAPI API, SQLAlchemy models, Alembic migrations, import/repair scripts
│   └── tests/                 # Backend API & business-logic tests (isolated DB)
├── frontend/                  # React/TypeScript browser interface, API client, and visual assets
│   └── tests/                 # Node ledger-analytics and report-math tests
├── docs/                      # specs/, rules/, workflows/, design/, tech/, agents/
│   ├── agents/                # Portable agent pack: guardrails, failure log, Evals, workflows
│   └── README.md              # docs/ classification, placement rules, and feature navigation
├── data/                      # Git-ignored local database, import reports, and exported charts
│
├── cli.py                     # Root CLI client (same FastAPI routes as the browser)
├── AGENTS.md                  # Root agent instructions and repo-wide invariants
├── HANDOFF.md                 # Latest stopping point for agent handoff
├── TODO.md                    # Unfinished and long-term tasks
├── REVIEW.md                  # Completed work awaiting human review
└── README.md                  # Project entry point and everyday workflow
```

## Everyday workflow

1. Read the matching contract via [docs/README.md](docs/README.md) and edit the backend models/routes or frontend components.
2. Run the backend tests and the frontend build and lint.
3. Verify the affected flow in the browser (desktop and mobile when layout changes) using the [development test account](#development-test-account).

### Common commands

```bash
cd backend && venv/bin/python -m pytest tests -q                   # Backend API & business-logic tests (isolated DB)
cd backend && venv/bin/python -m uvicorn app.main:app --reload     # Run the local API
cd frontend && npm run build && npm run lint                        # Frontend TypeScript/Vite build & lint
cd frontend && node tests/ledgerAnalytics.test.mjs && node tests/reportMath.test.mjs   # Frontend calculation tests
cd frontend && npm run dev                                          # Run the local frontend
```

For historical transfer classification, see the [transfer repair workflow](docs/workflows/transfer-repair-workflow.md); for multi-location setup, see [shared backend configuration](docs/specs/data-sync-spec.md#shared-backend-configuration).

## Documentation ownership

This is the only full map of which file owns what; other files link here in one line instead of copying it. `docs/` internal classification lives in [docs/README.md](docs/README.md).

- **Project and documentation entry points**
  - `README.md`: Shared entry point (features, quick start, CLI, terminology, repository map, everyday workflow, this map).
  - [docs/README.md](docs/README.md): `docs/` classification, placement rules, and feature-to-doc navigation.
  - `backend/README.md`, `frontend/README.md`: Short per-package setup notes that link back to `docs/`.

- **Agent guidance and detailed docs**
  - [AGENTS.md](AGENTS.md): Agent essentials, commands, boundaries, and repo-wide non-regression invariants.
  - [docs/agents/](docs/agents/): Portable agent pack (guardrails, provenance, Evals, workflows).
  - `docs/specs/`, `docs/rules/`, `docs/workflows/`, `docs/design/`, `docs/tech/`: Exact feature and system specs, must-follow rules, step-by-step procedures, design rationale, and technology/implementation notes.

- **Work tracking**
  - [HANDOFF.md](HANDOFF.md): Latest stopping point.
  - [TODO.md](TODO.md): Unfinished and long-term tasks (including the former engineering backlog).
  - [REVIEW.md](REVIEW.md): Completed work awaiting human review.

## Generative AI Acknowledgment

Special thanks to **Antigravity** (Google DeepMind) for the invaluable help throughout the development, ledger reconciliation, and data cleanup of PiggyNest. This project and its clean financial records would not have been possible without your assistance!
