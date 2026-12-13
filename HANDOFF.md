# Handoff

## Snapshot

- Updated: 2026-12-13. Branch: `main`. Latest work: Finance Notes became a built-in feature (no Settings toggle; `finance_notes_enabled` dropped from the API, DB column kept unused) and notes now open as rendered Markdown with an **Edit** button (built-in parser `frontend/src/utils/markdown.ts`, no new dependency). Contract in `docs/specs/features-spec.md`.
- Previous: plan items with cap/target kind and own cycle (`423cff3`, contract in `docs/specs/planning-spec.md`).
- Working tree: the owner's `.DS_Store` change is unrelated; preserve it. Verify with `git status --short`.

## In-progress work

None. The only live DB is the vault `../PiggyBank/piggynest.db`; at the owner's request the stale `data/piggynest.db` and the pre-migration backups were moved to the macOS Trash on 2026-12-13. The `PiggyBank` GitHub repo was found public (its first commit holds `piggynest.db`); the owner made it private on 2026-12-13, and the vault was then pushed as `8329761`. See `docs/agents/provenance.md` for the `--reload` auto-migration pitfall.

## Verification notes

- Backend `pytest tests -q` -> `99 passed`; frontend `npm run lint`, `npm run build`, `markdown`/`planningMath` tests passed.
- Notes browser check (temp DB, ports 8765/5199): rendered view, Edit -> Ctrl/Cmd+S -> back to view, 375 px mobile without overflow.
- Browser (temp DB, ports 8765/5199, dark mode): mixed plan with weekly/daily caps and two targets; carried shortfall, a two-PiggyBank target (internal transfer not counted), shared-PiggyBank error, desktop and 375 px mobile without overflow; no console errors besides a stale-token 401 before sign-in.
- README's Bob email `bob@piggynest.test` is rejected by the backend email validator (`.test` is reserved); manual testing used `bob@example.com`.
