# Agent Workflows

Tool-agnostic workflow lifecycle (`Scope → Build → Eval → Schedule`) for designing, grading, and scheduling recurring agent tasks in PiggyNest.

## Scope → Build → Eval → Schedule

1. **Scope**: Define a minimal v0 boundary—target inputs, allowed write paths, read-only sources, and explicit non-goals.
2. **Build**: Reuse existing shared modules, schemas, and single-source pipelines rather than ad-hoc scripts.
3. **Eval**: Verify manually against [evals.md](evals.md) criteria before automating.
4. **Schedule**: Only after manual runs pass Eval consistently, attach a schedule or batch cadence and route summaries to a reviewable output folder.

## Candidate Workflows & Next Directions

- **Legacy transfer audit**: Run `backend/repair_transfer_ids.py` read-only to list unresolved `type=transfer` rows; output is a report for the owner, never an automatic `--apply`. Eval gate: the audit is read-only and its counts match the [transfer repair workflow](../workflows/transfer-repair-workflow.md).
- **Recurring transaction runs**: The idempotent `run-due` endpoint described in [pending, notifications, recurring](../specs/pending-notifications-recurring-theme-spec.md) writes ledger rows automatically; scheduling it requires repeated runs to create no duplicates.
- **Next Directions**: Add golden Excel backup fixtures covering both PiggyBank and bank transfers once the backup format stabilizes.
