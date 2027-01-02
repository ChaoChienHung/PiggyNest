# PiggyNest 🐷

PiggyNest is a personal finance app for tracking money across separate PiggyBanks, such as bank accounts, cash, and transit cards. It has a FastAPI backend, a React frontend, and a local SQLite database.

## Features

- **Accounts:** Set a password the first time, then unlock with just that password in any browser or phone; with several accounts, [choose which one](backend/.env.example) unlocks, and the others sign in with email. With SMTP configured, users can receive a username reminder or a code to reset a forgotten password.
- **PiggyBanks and transactions:** Keep a balance for each PiggyBank and currency. Add, categorize, and edit transactions by ID in the browser or CLI, or add one straight from the Dashboard; a new entry can be a percentage of the current balance.
- **Transfers:** Move money between owned PiggyBanks with two linked transactions, or record a transfer to or from an outside account with one transaction.
- **Recurring and pending:** Schedule repeating entries, on a day you pick, and edit them anytime, including which PiggyBanks pay and how much each, or a percentage of the balance worked out at each run; restart a stopped schedule or run one right away; optionally get an in-app reminder some days before a run; bills whose amount, date, or currency varies wait in the Pending Cart until you confirm what your bank charged; stage delayed payments before they settle.
- **Reports:** Compare PiggyBanks in one display currency with daily web exchange rates or your own, view combined charts, inspect daily, monthly, and yearly numeric summaries, and choose which categories count as income and spending. Rename or delete a category and its entries follow.
- **Financial planning:** Save multiple financial plans (turning one active at a time or disabling all without deleting); set spending caps and savings targets as a percentage or amount of income, each on its own daily, weekly, monthly, or yearly cycle from a start date, track rollover, set aside money for goals across PiggyBanks, and view the planned shares in a pie chart.
- **Backups:** Export and import Excel backups. Import adds new PiggyBanks; it does not merge independently edited copies of an existing PiggyBank.
- **Phone:** Open the same app on a phone through your own Tailscale network and add it to the home screen; the computer must be on.
- **Multiple locations:** Point browser and CLI clients at one shared backend to use the same ledger from different places.

See the [feature guide](docs/specs/features-spec.md) for the implementation areas and links to each feature's detailed behavior.

## Quick start

Install both parts once (the install lines below), then start everything with one command from the repository root:

```bash
python3 start.py
```

It builds the pages, starts the backend, and prints the address to open: `http://127.0.0.1:4174`, or the phone's. Ctrl-C stops everything. Rerun it after the code changes.

For development, where changes show at once, run the two parts separately. Start the backend in one terminal:

```bash
cd backend
python3.12 -m venv venv
venv/bin/python -m pip install -r requirements.txt
venv/bin/python -m uvicorn app.main:app --reload
```

Use Python 3.12 for a new backend environment; the pinned SQLAlchemy version fails to import under Python 3.15. If `venv` already exists, run the last command with its working `venv/bin/python` instead of an `uvicorn` executable that may point to another Python version. The API runs at `http://127.0.0.1:8000`, with interactive documentation at `/docs`. Its default database is `data/piggynest.db` at the repository root; `data/` is ignored by Git.

**Private data vault (optional):** `PiggyNest` works standalone with `data/piggynest.db`, or you can mount a separate **Private** `PiggyBank` vault repository (`../PiggyBank`) so `piggynest.db` is versioned and pushed separately without risking leaks in this public repo. See [Private Data Vault (PiggyBank)](#private-data-vault-piggybank) below.

Start the frontend in another terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. For account recovery email, configure the backend using [`.env.example`](backend/.env.example) and the [recovery guide](docs/specs/account-recovery-spec.md). To connect from multiple locations, use the [shared backend configuration](docs/specs/data-sync-spec.md#shared-backend-configuration); a reachable backend must be deployed separately.

### On your phone

Do the one-time [Tailscale setup](docs/workflows/phone-access-workflow.md#set-up-once) first. After that, run `python3 start.py` and keep the computer awake. With Tailscale connected on the phone, open `https://<computer>.<tailnet>.ts.net:10443`. To add the phone pages to a backend that is already running, use `npm run phone` in `frontend/` instead. If the page does not open, see [what each error means](docs/workflows/phone-access-workflow.md#when-it-does-not-open).

## CLI

Run the root CLI from the repository root using the backend virtual environment. It goes through the same FastAPI routes as the browser with feature parity across account registration/recovery, PiggyBanks & Net Worth, transactions (view/add/edit/delete with category menu and converting single edits to Pending or Recurring), same- and cross-currency PiggyBank transfers, Pending Cart, Recurring Schedules, category management, numeric reports, PNG chart export to `data/diagram/`, Settings & exchange rates, Excel backup export/import, and local DB inspection. When no local server is running, it automatically loads the local FastAPI app in-process so you do not need to start `uvicorn` first; if the local server is already running, it connects over HTTP. Its database inspector reads only the local development database.

```bash
source backend/venv/bin/activate
python3 cli.py
```

Set `PIGGYNEST_API_URL` to use a shared backend. When pointing to a remote API, the CLI strictly uses HTTP and disables both local in-process fallback and the database inspector.

## Private Data Vault (PiggyBank)

### Relationship between `PiggyNest` and `PiggyBank`

- **`PiggyNest` (this public repository)** is the application engine (FastAPI backend, React frontend, Alembic migrations, CLI, and docs). Its `.gitignore` ignores `data/` and `*.db`, so no personal ledger data is ever committed here.
- **`PiggyBank` (optional private repository)** is a sibling personal data vault (e.g. `../PiggyBank`) where `piggynest.db` is intentionally **not** gitignored — it is tracked, committed, and pushed directly as your private Git backup (only `.DS_Store` and SQLite temporary journals `*.db-shm`, `*.db-wal`, `*.db-journal` are ignored).
- **Connecting is optional:** You can run `PiggyNest` completely standalone using its default `data/piggynest.db`, or connect it to `../PiggyBank` via `PIGGYNEST_VAULT_DIR` in `backend/.env` (gitignored). An explicit `DATABASE_URL` always overrides `PIGGYNEST_VAULT_DIR`.

### How to create and connect a `PiggyBank` vault

1. Create a **Private** repository on GitHub (for example, `PiggyBank`).
2. Create a sibling `../PiggyBank` directory next to `PiggyNest/` and configure its `.gitignore` so `piggynest.db` is tracked while SQLite temporary files are ignored:

   ```bash
   mkdir -p ../PiggyBank
   printf ".DS_Store\n*.db-shm\n*.db-wal\n*.db-journal\n" > ../PiggyBank/.gitignore
   ```

   Keep the real handoff in the vault's own `HANDOFF.md`; copy this repo's blank template to start.

3. Move your existing ledger into the vault (or skip this step to let `PiggyNest` create a fresh `piggynest.db` inside `../PiggyBank` on first startup):

   ```bash
   sqlite3 data/piggynest.db ".backup '../PiggyBank/piggynest.db'"
   rm data/piggynest.db
   ```

4. Initialize and push the private vault repository:

   ```bash
   cd ../PiggyBank
   git init -b main
   git add .gitignore piggynest.db
   git commit -m "chore: initialize PiggyBank vault with piggynest.db"
   git remote add origin https://github.com/<your-username>/PiggyBank.git
   git push -u origin main
   ```

5. Connect `PiggyNest` to the vault in `PiggyNest/backend/.env` (copied from [`backend/.env.example`](backend/.env.example), gitignored):

   ```env
   PIGGYNEST_VAULT_DIR=../PiggyBank
   ```

6. Restart the backend (`uvicorn`) or `cli.py`; both automatically target `../PiggyBank/piggynest.db`. To disconnect later and fall back to `data/piggynest.db`, remove or comment out `PIGGYNEST_VAULT_DIR` in `backend/.env`.

For single-writer commit/pull rules when using a Git-backed SQLite vault across machines, see [private SQLite vault](docs/specs/data-sync-spec.md#private-sqlite-vault-piggynest_vault_dir).

## Development test account

For local manual testing, register this disposable account in a fresh database if it is not already present:

- Username: `Bob`
- Email: `bob@example.com`
- Password: `BobTest2026!`

With a private vault connected, keep Bob out of it: his ledger is the local `data/piggynest.db`. Start PiggyNest on that one instead with:

```bash
PIGGYNEST_VAULT_DIR= python3 start.py
```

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
├── start.py                   # Starts the backend and the built pages with one command
├── cli.py                     # Root CLI client (same FastAPI routes as the browser)
├── AGENTS.md                  # Root agent instructions and repo-wide invariants
├── HANDOFF.md                 # Blank handoff template (the real one lives in the vault)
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
python3 start.py                                                   # Everyday use: backend and built pages together
cd backend && venv/bin/python -m pytest tests -q                   # Backend API & business-logic tests (isolated DB)
cd backend && venv/bin/python -m uvicorn app.main:app --reload     # Run the local API
cd frontend && npm run build && npm run lint                        # Frontend TypeScript/Vite build & lint
cd frontend && node tests/ledgerAnalytics.test.mjs && node tests/reportMath.test.mjs && node tests/recurrence.test.mjs && node tests/balanceShare.test.mjs   # Frontend calculation tests
cd frontend && npm run dev                                          # Run the local frontend
cd frontend && npm run phone                                        # Build and serve the pages for a phone (Tailscale)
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
  - [HANDOFF.md](HANDOFF.md): Blank handoff template; with a private vault mounted, the real one lives in the vault.
  - [TODO.md](TODO.md): Unfinished and long-term tasks (including the former engineering backlog).
  - [REVIEW.md](REVIEW.md): Completed work awaiting human review.

## Generative AI Acknowledgment

Special thanks to **Antigravity** (Google DeepMind) for the invaluable help throughout the development, ledger reconciliation, and data cleanup of PiggyNest. This project and its clean financial records would not have been possible without your assistance!
