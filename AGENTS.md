# AGENTS

Root instructions and **repo-wide non-regression invariants** for **PiggyNest** (FastAPI / SQLAlchemy / SQLite backend + React / TypeScript frontend). Shared features, terminology, and repository guide live in `README.md`; detailed subsystem docs live in `docs/`.

## Commands

Run the smallest relevant check first; run both backend and frontend gates before handoff or cross-module changes:

```bash
cd backend && venv/bin/python -m pytest tests -q   # Backend API & business-logic tests (isolated DB)
cd frontend && npm run build && npm run lint       # Frontend TypeScript/Vite build & lint
```

Cover both **PiggyBank transfers** and **bank transfers** with API tests whenever transaction or backup behavior changes, and verify the affected forms on **desktop and mobile** when UI layout changes. For manual local testing, use the disposable **Bob** account documented in `README.md#development-test-account`.

## Boundaries

### Always

- Read `README.md` (`#features`, `#terminology`, `#repository-guide`) before changing code or data; check `HANDOFF.md` and `git status --short` when resuming work.
- Read the matching subsystem doc in the routing table below before modifying backend models, transfers, sync, recovery, or frontend components; reuse shared tokens from `frontend/src/index.css`.
- Keep documentation coherent as a whole; update `HANDOFF.md` (`<= 2,000` tokens, hard limit `6 KiB` UTF-8) when in-progress state changes without copying backlog from `TODO.md`.
- Review your diff, relevant backend/frontend tests, and desktop/mobile UI behavior before finishing; report what was verified and what was not.

### Ask first

- Installing new dependencies, deleting user/ledger data, running destructive migrations, pushing, or deploying unless already authorized.
- When a contract is ambiguous or a fix crosses subsystem boundaries into a broad refactor: report verified facts and the smallest workable option first.

### Never

- Commit secrets, API keys, passwords, tokens, or real production/user databases (never reuse the Bob test password on any deployed environment).
- Edit SQLite ledger rows (`data/piggynest.db`) directly by hand instead of migrating/operating through SQLAlchemy models and tested scripts.
- Treat unassigned items in `TODO.md` or `REVIEW.md` as active work to resume.
- Bypass user-scoping on API queries or silently overwrite/merge independently edited PiggyBanks across multi-location clients by local numeric ID.

## On-demand subsystem contracts

Delegate detailed feature designs and repair/recovery specifications to `docs/` so this root file stays compact:

| Subsystem | Scope | Contract |
| --- | --- | --- |
| Overview & Roadmap | System map, feature summary & engineering optimizations | `docs/README.md`, `docs/architecture.md`, `docs/features.md`, `docs/tech-stack.md`, `docs/design-decisions.md`, `docs/engineering-optimizations.md` |
| Multi-Device Sync | Multi-location backend sharing, backup & Excel add-only sync | `docs/data-sync.md`, `docs/legacy-import.md` |
| Transfers & Repair | Bank transfer `entry:<id>` classification (`backend/repair_transfer_ids.py`) | `docs/transfer-repair.md` |
| Account Recovery | Email reset tokens, attempt limits & token invalidation | `docs/account-recovery.md` |
| Pending UI / Themes | Pending notifications & recurring theme rules | `docs/pending-notifications-recurring-theme.md` |

## Repo-wide non-regression invariants

- **Single source of truth & user isolation**: SQLAlchemy models define the persisted schema (`data/piggynest.db` for dev; isolated DB for tests). Every bank, transaction, category, and backup operation must strictly scope to the authenticated user.
- **PiggyBank vs. bank transfer semantics**:
  - A **PiggyBank transfer** creates two signed transactions atomically under one shared `transaction_id` (deleting either transaction or either PiggyBank removes both sides). Cross-currency transfers require separately entered sent/received amounts; same-currency transfers keep equal and opposite amounts. Exclude PiggyBank transfers from income and spending totals.
  - A **bank transfer** (`transfer_out` or `transfer_in`) is one signed transaction with its own `entry:<id>` logical ID; keep direction consistent with its signed amount and classify historical unpaired transfers via `backend/repair_transfer_ids.py` only after review.
- **UI clarity & accessibility**: Shared visual tokens live in `frontend/src/index.css`; keep desktop and mobile transaction flows usable. In UI labels, use text **or** an emoji (whichever is clearer, never both), and ensure emoji-only controls (e.g., pig menu, `✕` delete button) carry accessible names.
- **Recovery & backup safety**: Account recovery endpoints must never reveal whether an email exists or leak reset codes in responses; keep codes short-lived, single-use, attempt-limited, delivered only to the registered email, and invalidate old tokens upon password reset. Keep Excel backup strictly add-only.
- **Minimal toolchain**: Keep the app runnable with Python (`pip`) + Node.js (`npm`) with cleanly separated backend and frontend commands.

## Engineering discipline & tracking

- **Turn repeated mistakes into executable constraints**: Reproduce recurring ledger, transfer, or UI bugs, tighten SQLAlchemy/API boundaries, and add targeted `pytest` coverage (especially across both PiggyBank and bank transfer flows).
- **Documentation ownership**: Keep `README.md` for human setup/terminology/navigation, `AGENTS.md` + `docs/` for contracts and invariants, `HANDOFF.md` for the latest stopping point, `TODO.md` (and `docs/backlog.md`) for unfinished work, and `REVIEW.md` for completed work awaiting review.
