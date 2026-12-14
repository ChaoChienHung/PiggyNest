# Handoff

## Snapshot

- Updated: 2026-12-14. Branch: `main`. Latest work:
  1. Finance Notes Markdown viewer (`frontend/src/utils/markdown.ts`, `frontend/src/components/MarkdownView.tsx`, `frontend/src/pages/FinanceNotes.tsx`, `frontend/src/index.css`) renders KaTeX LaTeX formulas (`$...$` / `$$...$$`, `trust: false`, currency `$` kept plain) and Ludwigia-style scrollable flexible tables with column alignment; fixed pinned-button dark-mode CSS specificity + filled `<Pin>` icon + sidebar `<Pin>` flex-shrink.
  2. Built-in multi-plan Budget Planning (`backend/migrations/versions/0007_plan_is_active.py`, `backend/app/models/planning.py`, `backend/app/schemas/planning.py`, `backend/app/api/v1/planning.py`, `frontend/src/api/planning.ts`, `frontend/src/pages/Planning.tsx`): always available without a Settings module toggle (`monthly_planning_enabled` dropped from API/UI, DB column kept unused alongside `finance_notes_enabled`); users can save multiple plans, turn one active at a time (`uq_monthly_plans_one_active_per_user`), or disable all without deleting (`PATCH /api/v1/planning/plans/{id}/active`); future multi-active conflict detection recorded in `TODO.md`.
  3. Full Excel backup (`backend/app/api/v1/backup.py`, `frontend/src/api/backup.ts`, `frontend/src/pages/Settings.tsx`, `cli.py`): exports/imports `Budget Plans`, `Plan Items` (remapping target `piggy_bank_ids` to newly created banks), and `Finance Notes` alongside `Piggy Banks`, `Transactions`, and `Categories` (backwards-compatible with legacy 3-sheet workbooks; imported plans stay `is_active = False` when an active plan already exists). Single-DB-by-tables rationale and layout documented in `docs/design/design-decisions.md`, `docs/tech/tech-stack.md`, `docs/specs/architecture-spec.md`, and `docs/specs/data-sync-spec.md`.
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. Verify with `git status --short`.

## In-progress work

None. Live DB `../PiggyBank/piggynest.db` was untouched (note: starting the backend against `../PiggyBank/piggynest.db` will apply Alembic revision `0007_plan_is_active`).

## Verification notes

- Backend `venv/bin/python -m pytest tests -q` -> `104 passed` (includes new backup round-trip/legacy/validation tests in `test_backup.py` and multi-plan/migration tests).
- Frontend `npm run lint` and `npm run build` passed after final edits; JS unit suites (`markdown`, `planningMath`, `ledgerAnalytics`, `reportMath`) passed earlier with no subsequent changes to those modules.
- Live browser check not run (Chrome remote debugging was not active when checked earlier).
- README's Bob email `bob@piggynest.test` is rejected by the backend email validator (`.test` is reserved); manual testing should use `bob@example.com`.
