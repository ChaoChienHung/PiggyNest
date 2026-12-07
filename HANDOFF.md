# Handoff

## Snapshot

- Updated: 2026-12-08. Branch: `main`.
- Stopping point:
  1. Added `PIGGYNEST_VAULT_DIR` support in `backend/app/core/config.py`, `cli.py`, and `backend/.env.example`, initialized local sibling `../PiggyBank` private ledger vault (`ChaoChienHung/PiggyBank`) with `piggynest.db`, configured gitignored `backend/.env` (`PIGGYNEST_VAULT_DIR=../PiggyBank`), and deleted `data/ludwig-taiwan-reconcile-20261121-174205.json` (while preserving `data/piggynest.db` and `data/backups/piggynest-before-ludwig-taiwan-reconcile-20261121-172911.db` as local fallbacks).
  2. Added single-transaction edit conversion to **Pending** (`POST /api/v1/transactions/{id}/convert-to-pending`) and **Recurring** (`POST /api/v1/transactions/{id}/convert-to-recurring`) across backend, frontend (`PiggyBankView.tsx`), and `cli.py` (which also gained Pending Cart and Recurring Schedules menus), plus spec/doc updates and tests.
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. `backend/.env` and `data/` remain Git-ignored. Verify with `git status --short`.

## In-progress work

None.

## Verification notes

- Backend: `cd backend && venv/bin/python -m pytest tests -q` (includes `test_config.py`, `test_cli.py`, and `test_pending_notifications_recurring.py`).
- Frontend: `cd frontend && npm run lint && npm run build` and `node tests/ledgerAnalytics.test.mjs && node tests/reportMath.test.mjs`.
- Vault check: `settings.VAULT_DIR` resolves to `../PiggyBank`, `sqlite3 -readonly ../PiggyBank/piggynest.db "PRAGMA integrity_check;"` returns `ok`.
- Browser visual check for the Edit Transaction mode tabs (`One-time | Recurring | Pending`) on desktop/mobile was not run in this session.
