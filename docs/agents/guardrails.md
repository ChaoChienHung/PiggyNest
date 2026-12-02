# Agent Guardrails

This document complements [AGENTS.md](../../AGENTS.md) with tool-agnostic boundaries across any AI coding agent (Antigravity, Claude Code, Codex, Cursor, etc.).

## Soft Rules vs. Hard Guardrails

Keep judgment-based preferences in Markdown prose; enforce non-negotiable invariants with deterministic scripts, schemas, hooks, or automated tests.

| Layer | Purpose | Where it lives in PiggyNest |
| --- | --- | --- |
| **Soft Rules (Prose)** | UI wording, design trade-offs, review habits, documentation placement | `AGENTS.md`, [design decisions](../design/design-decisions.md), [docs/README.md](../README.md) |
| **Hard Guardrails (Deterministic)** | Catch ledger, transfer-pairing, user-scoping, migration, and recovery regressions | `cd backend && venv/bin/python -m pytest tests -q`, `cd frontend && npm run build && npm run lint`, Alembic revisions in `backend/migrations/`, Pydantic schemas in `backend/app/schemas/` |

## Non-Negotiable Boundaries

Repo-wide invariants (user isolation, PiggyBank vs. bank transfer semantics, recovery and backup safety) live in [AGENTS.md](../../AGENTS.md#repo-wide-non-regression-invariants); only agent-collaboration boundaries are added here.

- **Ledger data isolation**: Never hand-edit `data/piggynest.db` or private legacy CSVs and reports; change ledger rows only through SQLAlchemy models, Alembic migrations, and audited scripts that support a read-only dry run (e.g. [transfer repair](../workflows/transfer-repair-workflow.md)) before `--apply`.
- **Test data isolation**: Automated tests use an isolated SQLite database; manual browser checks use only the disposable Bob account from [README.md](../../README.md#development-test-account), and browser fixtures must clean up any rows they create.
- **Secrets**: Keep `SECRET_KEY`, SMTP credentials, and `.env` files out of Git.
