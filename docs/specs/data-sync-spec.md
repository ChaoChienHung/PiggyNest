# Backup identity and future synchronization

## Current behavior

The Excel backup is an add-only account export and import covering PiggyBanks, Transactions, Categories, goals (`Goals` + `Goal Changes`), Financial Plans (`Financial Plans` + `Plan Items`), and Finance Notes (`Finance Notes`) in one `.xlsx` workbook, not a two-way sync format. Older 3-sheet workbooks without the goal, planning, and notes sheets, and workbooks with the former `Savings Pockets` + `Pocket Changes` sheets, remain valid on import, as do `Plan Items` sheets without the `limit` column. An exported numeric `entry_id` identifies a transaction within its source database; the optional `original_amount` / `original_currency` columns carry a cross-currency entry's foreign charge, and 8-column `Transactions` sheets from older exports remain valid. Import validates all sheets inside the workbook, then assigns fresh numeric database IDs: it remaps PiggyBank IDs (for transactions, savings pockets, and plan targets) and pocket IDs, remaps the shared UUID of each PiggyBank transfer, and appends imported plans and notes atomically. If the destination user already has an active budget plan, any imported plans are inserted with `is_active = False` so the single-active-plan invariant (`uq_monthly_plans_one_active_per_user`) holds. Two databases can both have transaction `id=7` without either row being overwritten by Excel import. If the destination user already has a PiggyBank with the same name, the whole import is rejected. It does not merge independent changes under that name.

The separate legacy CSV importer follows the same local-ID principle and holds unclear PiggyBank transfers for review. It is a one-time migration tool, not a sync engine.

## Shared backend configuration

Keep numeric IDs as local primary keys and API edit/delete handles. For everyday use on multiple devices, run **one** backend with one persistent database and point both devices at that API. All writes then use the same ID sequence and transfer constraints. Keep Excel export as a portable backup and restore path.

The frontend uses `VITE_API_BASE_URL` at build or development-server time; its default is `http://127.0.0.1:8000/api/v1`. Set it to the shared HTTPS API URL, including `/api/v1`, on each frontend installation. The CLI uses `PIGGYNEST_API_URL` at runtime with the same URL. Without `PIGGYNEST_API_URL`, the CLI connects to a running local backend over HTTP or falls back to running the local FastAPI app in-process; when a remote API is selected, both local in-process fallback and CLI database inspection are disabled. The backend's `DATABASE_URL` must point to one persistent database volume; `SECRET_KEY` must be stable across restarts. Configure `ALLOWED_ORIGINS` with the exact browser origins as a JSON array, such as `["https://your-frontend.example"]`. Terminate TLS before the API, restrict direct database-file access, and use one writable backend instance for SQLite. These settings prepare the repo for a shared server; this repository does not provision a public host or transport security on its own.

Do not start separate writable copies of the database and assume they will merge. The backup importer still rejects same-name PiggyBanks and does not combine independent changes.

## Private SQLite Vault (`PIGGYNEST_VAULT_DIR`)

To keep this repository clean while backing up `piggynest.db` in a separate **Private** Git repository (e.g., `../PiggyBank`), set `PIGGYNEST_VAULT_DIR=../PiggyBank` in `backend/.env` (or as an environment variable). Both the FastAPI backend (`backend/app/core/config.py`), Alembic (`backend/migrations/env.py`), and `cli.py` resolve `PIGGYNEST_VAULT_DIR` relative to the repository root and point the default SQLite URL to `<VAULT_DIR>/piggynest.db`. An explicit `DATABASE_URL` always overrides `PIGGYNEST_VAULT_DIR` (so isolated tests and deployed databases remain unaffected).

Because SQLite binary files cannot be merged with `git merge`, treat a Git-backed vault strictly as a **single-writer** store: pull before starting the backend on a machine, and stop the backend (checking `sqlite3 -readonly piggynest.db "PRAGMA integrity_check;"`) before committing and pushing. For concurrent multi-device writes, use the [shared backend configuration](#shared-backend-configuration) above.

## Offline sync alternative

If offline editing and later merging become a product requirement, add a stable UUID to every PiggyBank and transaction. Keep the PiggyBank transfer's shared UUID as a separate logical operation ID. Export both stable and local IDs; on import, map by stable UUID and allocate local numeric IDs only for unseen objects. Importing the same backup again should be idempotent. A stable ID with different contents is a conflict to resolve, not an overwrite. Track revisions or an update timestamp with a base version, and record deletions as tombstones so an old backup cannot resurrect deleted transactions. Apply both sides of a PiggyBank transfer as one unit.

This is a proposed design only. Existing Excel files have no stable per-transaction UUID or deletion history, so they cannot safely provide full two-way synchronization. A migration and conflict-review UI would be needed before changing backup semantics.
