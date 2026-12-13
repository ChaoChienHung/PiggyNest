# Budget planning spec

The optional **Budget Planning** module (`/planning`) lets a user set budget caps on parts of their income and track them from a start date. It is enabled per user by the `monthly_planning_enabled` flag (the name predates the cycle setting). Feature overview: [features-spec.md](features-spec.md#budget-planning-and-finance-notes).

## Data model

Stored by SQLAlchemy models in `backend/app/models/planning.py` (Alembic revision `0005_plan_period_start_amounts`):

| Table | Field | Meaning |
| --- | --- | --- |
| `monthly_plans` | `user_id` | Owner. Not unique: the schema allows several plans per user, but the API serves only the oldest plan (`GET`/`PUT /api/v1/planning/plan`). |
| | `name` | Plan name (default `My Plan`). |
| | `period` | `daily`, `weekly`, `monthly`, or `yearly`. |
| | `start_date` | First day of cycle 0. |
| | `income_mode`, `manual_income_minor` | `actual`: all income recorded in each cycle; `manual`: a fixed expected income per cycle. |
| `plan_allocations` | `name`, `sort_order`, `categories_json` | One item and the spending categories that count against it (each category belongs to at most one item). |
| | `percentage` **or** `amount_minor` | Exactly one is set: a share of the cycle's income base, or a fixed amount per cycle. |

Every item is a **cap** ("at most"); there are no savings or spending kinds. A fixed amount requires `income_mode = manual`; its share is `amount / manual_income`. The total share of all items cannot exceed 100%; the rest is **Unplanned**.

## Cycles

- Cycle `n` starts `n` periods after `start_date`: daily +n days, weekly +7n days, monthly and yearly keep the start's day of month, clamped to shorter months and always measured from the original start (a plan starting Jan 31 has cycles Feb 28, Mar 31, …).
- Entries before `start_date` are ignored. PiggyBank internal transfers are excluded from income and spending, as everywhere else.

## Budget rollover

For each item, every cycle adds its budget (percentage × that cycle's income base, or the fixed amount) and subtracts spending in its linked categories. The running balance carries into the next cycle in both directions: unspent budget is added, and overspending is deducted. So the amount left after cycle `n` equals the total budget minus the total spending from `start_date` through cycle `n`. An item with no linked categories accumulates its whole budget (money set aside).

## Period conversion

The pie chart shows **planned** shares only (actual spending charts live in Graph Analysis). Its dropdown converts the per-cycle amounts through their yearly total with 1 year = 12 months = 365 days and 1 week = 7 days (`PERIODS_PER_YEAR` in `frontend/src/utils/planningMath.ts`).

## Implementation and tests

- Backend: `backend/app/schemas/planning.py` (validation), `backend/app/api/v1/planning.py`; tests in `backend/tests/test_planning_and_notes.py` and `backend/tests/test_migrations.py`.
- Frontend: `frontend/src/utils/planningMath.ts` (cycles, rollover report, pie slices, conversion), `frontend/src/pages/Planning.tsx`, `frontend/src/components/PlanBudgetReport.tsx`, `frontend/src/components/PlanAllocationPie.tsx`; tests in `frontend/tests/planningMath.test.mjs`.
