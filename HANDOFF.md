# Handoff

## Snapshot

- Updated: 2026-12-16. Branch: `main`. Latest work:
  1. Unified Graph Analysis UI across Dashboard (`/analysis`) and single-PiggyBank (`/analysis?bank=<id>`) in `frontend/src/components/StatisticsCharts.tsx`, `frontend/src/pages/Analysis.tsx`, `frontend/src/context/useLedgerEntries.ts`, and `frontend/src/index.css`; removed the duplicated `analyticsOnly` analytics block from `frontend/src/pages/PiggyBankView.tsx`. Single-card layout with View Scale + Analytics Metric (`Running Balance` / `Income` / `Expenses`) selectors, prominent 3-card KPI summary strip (`Ending Balance` / `Income` / `Spending`) above the main gradient `AreaChart` (with evenly spaced daily time axis), and side-by-side `{Daily/Monthly/Yearly} Summary` `BarChart` + `ExpenseCategoryChart` below. Single-bank mode preserves native currency without requiring exchange rates.
  2. Finance Notes Markdown viewer (`frontend/src/utils/markdown.ts`, `frontend/src/components/MarkdownView.tsx`, `frontend/src/pages/FinanceNotes.tsx`, `frontend/src/index.css`) renders KaTeX LaTeX formulas (`$...$` / `$$...$$`, `trust: false`, currency `$` kept plain) and Ludwigia-style scrollable flexible tables with column alignment; fixed pinned-button dark-mode CSS specificity + filled `<Pin>` icon + sidebar `<Pin>` flex-shrink.
  3. Built-in multi-plan Budget Planning (`backend/migrations/versions/0007_plan_is_active.py`, `backend/app/models/planning.py`, `backend/app/schemas/planning.py`, `backend/app/api/v1/planning.py`, `frontend/src/api/planning.ts`, `frontend/src/pages/Planning.tsx`): always available without a Settings module toggle (`monthly_planning_enabled` dropped from API/UI, DB column kept unused alongside `finance_notes_enabled`); users can save multiple plans, turn one active at a time (`uq_monthly_plans_one_active_per_user`), or disable all without deleting; future multi-active conflict detection and `cli.py` parity recorded in `TODO.md`.
  4. Full Excel backup (`backend/app/api/v1/backup.py`, `frontend/src/api/backup.ts`, `frontend/src/pages/Settings.tsx`, `cli.py`): exports/imports `Budget Plans`, `Plan Items` (remapping target `piggy_bank_ids` to newly created banks), and `Finance Notes` alongside `Piggy Banks`, `Transactions`, and `Categories`; fixed browser blob revoke timing (`setTimeout`) + export confirmation message, and added double-round-trip verification in `backend/tests/test_backup.py`. Single-DB-by-tables rationale and layout documented in `docs/design/design-decisions.md`, `docs/tech/tech-stack.md`, `docs/specs/architecture-spec.md`, and `docs/specs/data-sync-spec.md`.
  5. Repo hygiene: `.DS_Store` added to `.gitignore` and untracked via `git rm --cached .DS_Store`; `../PiggyBank` vault synced (`PRAGMA integrity_check` `ok`, revision `0007_plan_is_active`).

## In-progress work

None.

## Verification notes

- Backend `venv/bin/python -m pytest tests -q` -> `105 passed` (includes `test_export_import_double_round_trip_preserves_all_data_and_balances`, full backup round-trip/legacy/validation tests, and built-in multi-plan/migration tests).
- Frontend `npm run lint` and `npm run build` passed after final edits.
- Read-only export+import simulation against `../PiggyBank/piggynest.db` (`user_id=2`: 9 banks, 4,991 txs, 22 categories, 1 plan, 7 notes) passed with exact cent-accurate balances, remapped plan targets, and verbatim notes.
- README's Bob email `bob@piggynest.test` is rejected by the backend email validator (`.test` is reserved); manual testing should use `bob@example.com`.
