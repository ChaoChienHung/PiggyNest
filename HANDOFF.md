# Handoff

## Snapshot

- Updated: 2026-12-13. Branch: `main`. Last commit `7328996` (planning cycles, start date, caps, rollover, pie); the follow-up below is committed on top.
- Stopping point: plan items now have a kind and their own cycle (owner-approved; contract in `docs/specs/planning-spec.md`):
  1. Alembic `0006_plan_item_kind_period_banks`: `plan_allocations` gains `kind` (`cap`/`target`), `period` (backfilled from the plan), `piggy_bank_ids_json`.
  2. Targets count net transfers into one or more chosen PiggyBanks (each PiggyBank feeds one target); shortfall carries forward, surplus does not. Caps keep the two-way rollover.
  3. Report shows each item's current own cycle as of today; editor has Type, Cycle and Size per item; the 50/30/20 starter's Savings is a target. Also: the starter button stays on one line.
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. Verify with `git status --short`.

## In-progress work

None. Backups of the owner's vault DB before migrations are in `data/` (git-ignored): `piggynest-before-0005-repair-20261213.db`, `piggynest-before-0006-20261213.db`. See `docs/agents/provenance.md` for the `--reload` auto-migration pitfall.

## Verification notes

- Backend `pytest tests -q` -> `98 passed`; frontend `npm run lint`, `npm run build`, `planningMath`/`ledgerAnalytics`/`reportMath` tests passed.
- Browser (temp DB, ports 8765/5199, dark mode): mixed plan with weekly/daily caps and two targets; carried shortfall, a two-PiggyBank target (internal transfer not counted), shared-PiggyBank error, desktop and 375 px mobile without overflow; no console errors besides a stale-token 401 before sign-in.
- README's Bob email `bob@piggynest.test` is rejected by the backend email validator (`.test` is reserved); manual testing used `bob@example.com`.
