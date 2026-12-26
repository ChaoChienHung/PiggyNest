# AGENTS

Root instructions and **repo-wide non-regression invariants** for **PiggyNest** (Python 3.12 FastAPI / SQLAlchemy / Alembic / SQLite backend + React 19 / TypeScript / Vite frontend). Shared features, terminology, repository map, everyday workflows, and the only full documentation-ownership map live in `README.md`; `docs/` classification and feature-to-doc routes live in `docs/README.md`.

## Related

- `README.md`: terminology, repository map, everyday workflow, and the full documentation-ownership map.
- `docs/`: contracts, procedures, guides, and implementation notes; enter through `docs/README.md`.
- `skills/`: portable task procedures (none yet); check triggers as described in Documentation & Skills below.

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

- **Enter through the indexes first (unconditional)**: before any non-trivial task, do both steps in Documentation & Skills (`docs/README.md` routes, `skills/` triggers) and read `README.md` (Terminology, Repository Map, Documentation ownership). When resuming work, read `HANDOFF.md` (the Vault's when one is mounted) and check `git status --short`. Read README `Features` before changing code or data.
- Read the matching subsystem contract (routed from `docs/README.md`) before modifying backend models, transfers, sync, recovery, or frontend components; reuse shared tokens from `frontend/src/index.css`.
- Keep documentation coherent as a whole: when editing any doc, read surrounding sections to prevent contradictions, duplication, or awkward local patches.
- Review your diff, relevant backend/frontend tests, and desktop/mobile UI behavior before finishing; report what was verified and what was not.
- **Working with the user**: act as an equal collaborator; when you disagree or see a risk, say so and give your reasons. Label guesses as guesses, and ask when the purpose is unclear. When explaining why, go step by step from the facts to the conclusion without skipping steps.
- Update `HANDOFF.md` (the Vault's when one is mounted; this repo's then stays a blank template) when in-progress state changes or when no work remains (target `<= 2,000` tokens, hard limit `6 KiB` UTF-8); never copy the backlog from `TODO.md`.
- **Personal content goes to the Vault**: when the private data repo is mounted (`PIGGYNEST_VAULT_DIR` in `backend/.env`, e.g. `../PiggyBank`), read its `AGENTS.md` first and write anything personal there: the user's own accounts, amounts, counterparties, import rules, preferences, drafts, and progress. The real handoff, for the program too, is the Vault's own `HANDOFF.md`; this repo's `HANDOFF.md` stays a blank template. Write to this public repo only what anyone who clones it can use. With no Vault, use the Git-ignored `docs/local/`. When unsure, treat it as personal.

### Ask first

- Installing new dependencies, deleting user/ledger data, running destructive migrations, pushing, or deploying unless already authorized.
- When a contract is ambiguous or a fix crosses subsystem boundaries into a broad refactor: report verified facts and the smallest workable option first.

### Never

- Commit secrets, API keys, passwords, tokens, or real production/user databases (never reuse the Bob test password on any deployed environment).
- Edit SQLite ledger rows (`data/piggynest.db`) directly by hand instead of migrating/operating through SQLAlchemy models and tested scripts.
- Treat unassigned items in `TODO.md` or `REVIEW.md` as active work to resume.
- Bypass user-scoping on API queries or silently overwrite/merge independently edited PiggyBanks across multi-location clients by local numeric ID.

## Documentation & Skills

This file holds no task-to-document routes: they live in one place so they can grow without growing this file. No agent loads these folders automatically, so before any non-trivial task:

1. **`docs/`**: read `docs/README.md` and open every document it routes the task to. To add a route, edit `docs/README.md`, not this file.
2. **`skills/`**: this repo has none yet. Once added, list triggers with `grep -H '^description:' skills/*/SKILL.md`; when a description's `Use when ...` matches, read that `SKILL.md` in full and follow it.

Repo-specific procedures go in `docs/workflows/`; portable, self-contained ones go in `skills/` (placement rules in `docs/README.md`).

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
