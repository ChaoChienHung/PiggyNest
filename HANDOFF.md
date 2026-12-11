# Handoff

## Snapshot

- Updated: 2026-12-11. Branch: `main`.
- Stopping point:
  1. Added optional **Monthly Savings & Budget Planning** and **Finance Notes** modules gated by two independent per-user Settings toggles (`monthly_planning_enabled`, `finance_notes_enabled`, defaulting to `false`).
  2. Backend (`0004_planning_and_notes` Alembic migration): added `monthly_plans`, `plan_allocations`, and `finance_notes` tables, schemas (`backend/app/schemas/planning.py`), user-scoped routers (`/api/v1/planning/plan`, `/api/v1/notes`), `PUT /api/v1/auth/me` flag persistence, and `DELETE /api/v1/auth/me` cleanup, plus `backend/tests/test_planning_and_notes.py`.
  3. Frontend: added Optional Modules toggles in `Settings.tsx`, conditional quick-links in `FloatingTools.tsx`, `/planning` (`Planning.tsx` + `planningMath.ts` excluding internal PiggyBank transfers), and `/notes` (`FinanceNotes.tsx` with search, pin/unpin, and delete confirmation).
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. `backend/.env` and `data/` remain Git-ignored. Verify with `git status --short`.

## In-progress work

None.

## Verification notes

- Backend: `cd backend && venv/bin/python -m pytest tests -q` -> `94 passed` (includes `test_planning_and_notes.py` and `test_migrations.py` at revision `0004_planning_and_notes`).
- Frontend: `cd frontend && node tests/planningMath.test.mjs && node tests/ledgerAnalytics.test.mjs && node tests/reportMath.test.mjs` passed; `npm run lint` and `npm run build` passed.
- Browser visual check for Settings Optional Modules toggles, `/planning`, and `/notes` on desktop/mobile was not run in this session.
