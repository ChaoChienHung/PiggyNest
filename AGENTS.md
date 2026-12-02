# AGENTS

Root instructions and **repo-wide non-regression invariants** for **PiggyNest** (Python 3.12 FastAPI / SQLAlchemy / Alembic / SQLite backend + React 19 / TypeScript / Vite frontend). Shared features, terminology, repository map, everyday workflows, and the only full documentation-ownership map live in `README.md`; `docs/` classification and feature-to-doc routes live in `docs/README.md`.

## Commands

Run the smallest relevant check first; run both backend and frontend gates before handoff or cross-module changes:

```bash
cd backend && venv/bin/python -m pytest tests/test_transactions.py -q   # Single backend module (swap by change)
cd frontend && npm run lint                                             # Frontend lint
cd frontend && npm run build                                            # Frontend TypeScript check + Vite bundle
cd backend && venv/bin/python -m pytest tests -q                        # Full backend API & business-logic suite (isolated DB)
```

Cover both **PiggyBank transfers** and **bank transfers** with API tests whenever transaction or backup behavior changes, and verify the affected forms on **desktop and mobile** when UI layout changes. For manual local testing, use the disposable **Bob** account documented in `README.md#development-test-account`.

## Boundaries

### Always

- Read `README.md` (`Features`, `Terminology`, `Repository Map`, and `Documentation ownership`) and `docs/README.md` (feature navigation) before changing code or data; check `HANDOFF.md` and `git status --short` when resuming work.
- Read the matching subsystem contract (routed from `docs/README.md`) before modifying backend models, transfers, sync, recovery, or frontend components; reuse shared tokens from `frontend/src/index.css`.
- Keep documentation coherent as a whole: when editing any doc, read surrounding sections to prevent contradictions, duplication, or awkward local patches.
- Review your diff, relevant backend/frontend tests, and desktop/mobile UI behavior before finishing; report what was verified and what was not.
- Update `HANDOFF.md` when in-progress state changes or when no work remains (target `<= 2,000` tokens, hard limit `6 KiB` UTF-8); never copy the backlog from `TODO.md`.

### Ask first

- Installing new dependencies, deleting user/ledger data, running destructive migrations, pushing, or deploying unless already authorized.
- When a contract is ambiguous or a fix crosses subsystem boundaries into a broad refactor: report verified facts and the smallest workable option first.

### Never

- Commit secrets, API keys, passwords, tokens, or real production/user databases (never reuse the Bob test password on any deployed environment).
- Edit SQLite ledger rows (`data/piggynest.db`) directly by hand instead of migrating/operating through SQLAlchemy models and tested scripts.
- Treat unassigned items in `TODO.md` or `REVIEW.md` as active work to resume.
- Bypass user-scoping on API queries or silently overwrite/merge independently edited PiggyBanks across multi-location clients by local numeric ID.

## Documentation & Skills

Delegate detailed rules to focused files so every rule is preserved without bloating the root prompt.

`docs/` contains:

- Specs and architecture (`specs/`), must-follow contracts (`rules/`)
- Repo-specific step-by-step procedures (`workflows/`)
- Design rationale (`design/`), technology and implementation notes (`tech/`), and the portable agent pack (`agents/`)

Use `docs/README.md` to find the relevant documents and subsystem contracts before editing (architecture, transfers & repair, multi-device sync & legacy import, account recovery, pending/recurring/themes). This repo has no `skills/` folder; repo-specific procedures belong in `docs/workflows/`.

## Repo-wide non-regression invariants

- **Single source of truth & user isolation**: SQLAlchemy models define the persisted schema, evolved through Alembic revisions in `backend/migrations/` (`data/piggynest.db` for dev; isolated DB for tests). Every bank, transaction, category, and backup operation must strictly scope to the authenticated user.
- **PiggyBank vs. bank transfer semantics**:
  - A **PiggyBank transfer** creates two signed transactions atomically under one shared `transaction_id` (deleting either transaction or either PiggyBank removes both sides). Cross-currency transfers require separately entered sent/received amounts; same-currency transfers keep equal and opposite amounts. Exclude PiggyBank transfers from income and spending totals.
  - A **bank transfer** (`transfer_out` or `transfer_in`) is one signed transaction with its own `entry:<id>` logical ID; keep direction consistent with its signed amount and classify historical unpaired transfers via `backend/repair_transfer_ids.py` only after review (`docs/workflows/transfer-repair-workflow.md`).
- **UI clarity & accessibility**: Shared visual tokens live in `frontend/src/index.css`; keep desktop and mobile transaction flows usable. In UI labels, use text **or** an emoji (whichever is clearer, never both), and ensure emoji-only controls (e.g., pig menu, `✕` delete button) carry accessible names.
- **Recovery & backup safety**: Account recovery endpoints must never reveal whether an email exists or leak reset codes in responses; keep codes short-lived, single-use, attempt-limited, delivered only to the registered email, and invalidate old tokens upon password reset. Keep Excel backup strictly add-only.
- **Minimal toolchain**: Keep the app runnable with Python (`pip`) + Node.js (`npm`) with cleanly separated backend and frontend commands.

## Engineering discipline & tracking

- **Turn repeated mistakes into executable constraints**: Reproduce recurring ledger, transfer, or UI bugs, tighten SQLAlchemy/API boundaries, and add targeted `pytest` coverage (especially across both PiggyBank and bank transfer flows). Record recurring agent pitfalls in `docs/agents/provenance.md`.
- **Documentation ownership**: `README.md` (`Documentation ownership`) is the only full map of which file owns what; elsewhere, link to it in one line. Do not duplicate file-by-file maps or backlogs; update `docs/README.md` when routing changes and the `README.md` Repository Map only when a folder's responsibility changes.
