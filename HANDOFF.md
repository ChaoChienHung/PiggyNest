# Handoff

## Snapshot

- Updated: 2026-12-13. Branch: `main`. Nothing committed.
- Stopping point: Budget Planning reworked (owner-approved design; contract in `docs/specs/planning-spec.md`):
  1. Alembic `0005_plan_period_start_amounts`: plans get `name`, `period` (daily/weekly/monthly/yearly), `start_date`; `user_id` no longer unique (API still serves one plan); items are caps with `percentage` **or** `amount_minor`; old `savings_target_pct` folded into a `Savings` item.
  2. Frontend: cycles counted from the start date, cumulative rollover report chart (surplus and overspend carry over), planned-share pie with Daily/Weekly/Monthly/Yearly conversion (year = 12 months = 365 days, week = 7 days), editor for cycle, start date, % or fixed amount (needs expected income).
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. Verify with `git status --short`.

## In-progress work

None. (2026-12-13: the owner's `uvicorn --reload` had auto-applied an abandoned intermediate `0005` revision to `../PiggyBank/piggynest.db`; with approval it was backed up to `data/piggynest-before-0005-repair-20261213.db` and repaired to `0005_plan_period_start_amounts`, with 2,767 transactions unchanged and integrity ok. The owner must restart that backend. See `docs/agents/provenance.md`.)

## Verification notes

- Backend `pytest tests -q` -> `96 passed`; frontend `npm run lint`, `npm run build`, `planningMath`/`ledgerAnalytics`/`reportMath` tests passed.
- Browser (temp DB, separate ports 8765/5199): owner's example plan created through the editor; report, rollover, cycle switching, and pie conversion (monthly 5,000 -> weekly 1,150.68) checked on desktop and 375 px mobile; no console errors. Dark mode not checked.
- README's Bob email `bob@piggynest.test` is rejected by the backend email validator (`.test` is reserved); manual testing used `bob@example.com`.
