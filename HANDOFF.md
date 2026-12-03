# Handoff

## Snapshot

- Updated: 2026-12-03. Branch: `main`.
- Stopping point: Implemented `Available Balance` (`Current Balance + Pending`) across `GET /api/v1/piggy-banks/{pb_id}/balance`, `Dashboard.tsx` (Total/Available Net Worth & PiggyBank cards), `PiggyBankView.tsx` (balance card), `cli.py`, and `docs/specs/pending-notifications-recurring-theme-spec.md`, plus backend/CLI tests and `REVIEW.md`.
- Owner decisions already applied: label is `Available Balance` (with net pending summary or `No pending items`), shown across PiggyBankView, Dashboard cards, Total Net Worth, and CLI, always displayed side-by-side even when pending count is 0; default `1 SGD = 24.00 NTD` for new accounts; mobile polish, automatic rates, finance chatbot, and monthly budgets remain deferred in `TODO.md`.
- Working tree: the owner's `.DS_Store` and `.vscode/settings.json` changes are unrelated; preserve them. Local `data/piggynest.db` and audit files are Git-ignored. Verify with `git status --short`; this handoff may be stale.

## In-progress work

None. Await human review of `REVIEW.md`; begin the author-driven tasks in `TODO.md` when the owner reprioritizes them.

## Verification notes

- Backend: `cd backend && venv/bin/python -m pytest tests -q` and frontend `npm run build && npm run lint` are the gates (see `AGENTS.md`); Node `tests/ledgerAnalytics.test.mjs` and `tests/reportMath.test.mjs` cover conversion through NTD, PiggyBank and bank transfers, empty calendar periods, year boundaries, and day/month/year aggregation.
- Earlier isolated Playwright checks at 1280px and 390px covered navigation, invalid jump input, live rate changes, net worth hiding after reload, Dashboard chips and charts, Reports figures and PiggyBank preselection, and horizontal overflow; fixtures wrote no database rows, and the 61-row Bob pagination check cleaned up and restored Bob's 20-row page size.
- A browser fixture with eight PiggyBanks and 30 categories verified menu search, scroll, fixed filter height, bulk actions, and matching Type/Date widths on desktop. Mobile was not reviewed for those fixes, per the owner's priority.
- The custom calendar, FAB, and analytics-route changes passed build/lint only; Playwright and browser control were unavailable, so they await visual review in `REVIEW.md`. The FAB renders at the document root so page animations do not move its fixed-position anchor.
