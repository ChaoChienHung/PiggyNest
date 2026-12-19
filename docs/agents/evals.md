# Agent Evals

Explicit acceptance criteria and verification gates for agent-driven edits and automated workflows in PiggyNest.

## Baseline Engineering Gates

The full gate is the backend tests plus the frontend build and lint listed in [AGENTS.md](../../AGENTS.md#commands); the per-check commands live there.

- Backend pytest suite passes without relaxed assertions, covering both **PiggyBank transfers** and **bank transfers** whenever transaction or backup behavior changes.
- Frontend `npm run build && npm run lint` reports zero errors; `node tests/ledgerAnalytics.test.mjs` and `node tests/reportMath.test.mjs` pass when analytics or reports change; `node tests/recurrence.test.mjs` when recurring day picking changes.
- Alembic migrations upgrade fresh and pre-Alembic databases (`backend/tests/test_migrations.py`).

## Workflow Eval Criteria

1. **Ledger correctness**: PiggyBank transfer legs share one `transaction_id`, stay equal and opposite in same-currency transfers, and are created, edited, and deleted atomically; income and spending totals exclude PiggyBank transfers.
2. **Boundary safety**: Every query stays scoped to the authenticated user; scripts that write ledger rows run a read-only audit first, and no change touches `data/piggynest.db` directly.
3. **Degradation & Reviewability**: Failures surface as clear API errors (e.g. HTTP 409 for unclassified legacy transfers, 503 when mail is unconfigured) without silent data changes; completed work lands in `REVIEW.md` with evidence and review focus.
