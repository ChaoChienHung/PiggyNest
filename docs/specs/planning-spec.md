# Financial planning spec

The **Financial Planning** feature (formerly Budget Planning; API paths and table names keep their old names; `/planning`, always available; legacy `users.monthly_planning_enabled` is kept unused) lets a user save multiple plans, turn individual plans on or off (`is_active`, at most one active at a time) without deleting them, cap what they spend and set what they save as parts of their income, and track both from a start date. Feature overview: [features-spec.md](features-spec.md#financial-planning-and-finance-notes).

## Data model

Stored by SQLAlchemy models in `backend/app/models/planning.py` (Alembic revisions `0004`–`0007` and `0011`–`0014_plan_income_categories`, `0017_plan_item_limits`):

| Table | Field | Meaning |
| --- | --- | --- |
| `monthly_plans` | `user_id` | Owner. Not unique: users can save multiple plans via `/api/v1/planning/plans` (`GET`/`POST /plans`, `PUT`/`DELETE /plans/{id}`, `PATCH /plans/{id}/active`); legacy `GET`/`PUT /api/v1/planning/plan` targets the active plan (falling back to the oldest). |
| | `name` | Plan name (default `My Plan`). |
| | `period` | The plan cycle: `daily`, `weekly`, `monthly`, or `yearly`. It sets the income period and the report's cycle navigator; new items start with it. |
| | `start_date` | First day of cycle 0, for the plan and every item. |
| | `income_mode`, `manual_income_minor` | `actual`: all income recorded in each plan cycle; `manual`: a fixed expected income per plan cycle. |
| | `income_categories_json` | Categories that count as the plan's income, ignoring case; empty counts all income. |
| | `is_active` | Whether this plan is currently enabled (`0` or `1`). Partial unique index `uq_monthly_plans_one_active_per_user` enforces at most one active plan per user while allowing all plans to be disabled without deletion. |
| `plan_allocations` | `name`, `sort_order` | One item. |
| | `kind` | `cap` ("at most", measured by spending) `target` ("at least", measured by the growth of PiggyBanks), or `goal` ("at least", measured by what is added to goals). An item links only what its kind uses. |
| | `period` | The item's own cycle (`daily` … `yearly`), counted from the plan's `start_date`. |
| | `percentage` **or** `amount_minor` | Exactly one is set: a share of income, or a fixed amount per item cycle. |
| | `categories_json` | Caps only: the spending categories that count against the item (each category belongs to at most one cap). |
| | `piggy_bank_ids_json` | Targets only: the PiggyBanks whose balance the item grows. Each PiggyBank belongs to at most one target. Deleted PiggyBanks drop out of the list. |
| | `goal_ids_json` | Goal items only: the [goals](#goals) the item fills. Each goal belongs to at most one item per plan. Deleted goals drop out of the list. |
| | `limit_minor` | Optional, in the display currency. On a cap, the most it may hold ([rollover](#caps-rollover)). On a goal item without a goal, the amount to reach of the goal it [creates](#goal-items-in-a-plan). Targets and linked goal items have none. |
| `piggy_banks` | `target_minor` | Unused and not exposed. An unreleased version set a target for a whole PiggyBank; the column stays because it may hold entered values. |
| `savings_goals` | `name`, `currency` | One purpose, linked to no PiggyBank; names are unique per user (ignoring case). The currency is fixed at creation. |
| | `initial_minor`, `target_minor` | Starting amount and the amount to reach, in the goal's currency. The API accepts no amount to reach; the form requires one. |
| `goal_changes` | `day`, `amount_minor` | Net adjustment on one day (one row per goal and day). A goal holds its starting amount plus all its changes. |

A fixed amount requires `income_mode = manual`; its share is the amount converted to the plan period divided by the expected income. The total share of all items cannot exceed 100%; the rest is **Unplanned**. Money that goes both to a PiggyBank and to a goal is planned once, as a target or as a goal item. Plans and backups from before `0017`, when goal items had a total of their own, still open and import, but must fit in 100% to be saved again.

## Cycles

- Cycle `n` starts `n` periods after `start_date`: daily +n days, weekly +7n days, monthly and yearly keep the start's day of month, clamped to shorter months and always measured from the original start (a plan starting Jan 31 has cycles Feb 28, Mar 31, …).
- Plan cycles give the income base; each item runs its own cycles from the same start date. A percentage item's budget for one of its cycles is its share of the income base of the plan cycle that cycle starts in, converted to the item's period.
- The report counts through a report date: the selected plan cycle's last day, or today if earlier. Each item shows its own cycle containing that date.
- Entries before `start_date` are ignored. PiggyBank internal transfers and [categories left out of totals](architecture-spec.md#categories-left-out-of-totals) are excluded from income and spending, as everywhere else.

## Income

A plan can choose which categories count as its income (for example only Salary). This applies to actual income, which sizes percentage items, and to what is received against an expected income. Other income is left out of both and shown as left out. With no category chosen, all income counts. The editor shows at once how much the choice counts over the last day, week, month, or year (the plan's cycle length).

## Plan contents and report

The page always shows a plan's **contents**: income, planned and unplanned share, the allocation pie, and each item's size and links. The **report** (cycle navigator, Plan Report chart, spending, income received, and each item's Spent / Saved) appears only while the plan is enabled and has started. Disabling a plan hides its report but deletes nothing.

## Expected income

With `income_mode = manual`, the report shows the income received in the selected plan cycle against the **Expected Income** (**Met**, **In progress**, or **Short** once the cycle has ended below it). It is not a target: it takes no share of the 100%, never carries into the next cycle, and never changes a budget, which always uses the expected amount. Plans on actual income have none; while they have no report, the pie shows shares without amounts.

## Caps: rollover

Every cycle of a cap adds its budget and subtracts spending in its linked categories. The running balance carries into the next cycle in both directions: unspent budget is added and overspending is deducted, so what is left equals the total budget minus the total spending since `start_date`. A cap with no linked categories accumulates its whole budget (money set aside).

A cap may have a **limit**, the most it may hold: each cycle starts with the carried balance plus the budget, but never more than the limit. Budget above it is shown as free to save and never carries, so spending later does not bring it back. Limits therefore need no goal and no manual updates.

## Targets: saving

PiggyBanks record where money really is, so a target never asks for a transfer just to be counted. **Saved** is the change in the total balance of its PiggyBanks during the cycle: every entry in minus every entry out, whatever its type. Transfers between its own PiggyBanks count for nothing, including the currency difference. The figure therefore peaks after payday and is final only when the cycle ends. To follow one purpose, use [goals](#goals). Like a cap's balance, the difference carries both ways: a shortfall is added to the next cycle's target and extra savings are deducted from it (never below 0; the rest keeps carrying and shows as **ahead**). Status: **Met** when nothing is left to save this cycle, **Behind** while a shortfall from earlier cycles remains, otherwise **In progress**.

## Goals

A PiggyBank records **where** money is; a goal records **what it is for** ("12,000 of 15,000 for the emergency fund"). The two are independent: a goal belongs to no PiggyBank, outlives any plan, and may be spread over any accounts. In plans, a target decides how much income goes to which accounts; a goal item decides how much to set aside for a purpose.

Financial Planning has two sections, **Plans** (opens first) and **Goals**. Goals are managed only there.

- Goals never create or change transactions, and no entry form asks about them, so a PiggyBank always matches the real account.
- **Reserved** = all goals' saved amounts, including goals already reached, because that money is still kept for them. It is part of the PiggyBank balances, not extra money. The Dashboard never shows amounts to reach or progress; those stay in the Goals section.
- **Unassigned** = all PiggyBanks − reserved. Both are always calculated, in the display currency at the current rate. The Goals section and the Dashboard show them (hidden with net worth; left out while a rate is missing). Below zero, the page warns that reserved money has been used, and the user decides which goal to lower. The app does not know which PiggyBank holds a goal's money, so it cannot warn about a single account.
- The user edits the saved amount; the API stores the difference on the user's local day. The amount given at creation is money already there, so it is not a change.

### Goal items in a plan

A PiggyBank target and a goal item are always separate entries, and neither changes the other.

- **Enabling a plan sets up its goals.** A goal item needs only a name and an amount to reach. When its plan is enabled (or saved while enabled), it is linked to the goal with the same name, ignoring case, or a new goal is created in the display currency. The amount to reach moves to the goal and is kept only there; a goal in another currency keeps its own. Two items cannot fill one goal.
- Disabling, replacing, or deleting a plan never changes a goal, because its money is real. A later plan with the same goal continues from what it holds. A goal the user deletes is not created again.
- **Adding money is confirmed by the user.** In the current cycle, an item with one goal offers what is still needed, and the user adds that or another amount. It is never added automatically, since the plan does not know what was really kept. It is stored like any edit of the saved amount.

- **Set aside** is what was added to the item's goals during the cycle (unlike **Reserved**, everything they hold), converted at the current rate. Changes on one day are netted first; a day that took money out counts as 0, because using the money for its purpose is not un-saving.
- **Need** is never more than the goals still lack. Once all are full the item is **Full** and asks for nothing. After the money is used it asks for its normal amount again, without a debt for full cycles or for what was used; ordinary shortfalls still carry, up to what is lacking. A goal without an amount to reach has no upper limit.
- Spending a goal's money lowers its PiggyBank, so a target on that PiggyBank shows it as less saved, like any other spending.

API: `GET`/`POST /api/v1/planning/goals`, `PUT`/`DELETE /api/v1/planning/goals/{id}`. Before `0013` goals were *savings pockets* inside one PiggyBank; the migration kept their amounts and history, took the PiggyBank's currency, and turned targets that followed pockets into goal items.

## Switching between plans

"Fill the emergency fund first, then invest" needs only one plan, with a [goal item](#goal-items-in-a-plan) beside the PiggyBank target. Budgets that differ in other ways are separate plans with one active at a time.

- **Duplicate** opens the editor on an unsaved copy named `<name> copy`, disabled by default.
- A plan counts every cycle since its `start_date`, including cycles when it was disabled. Enabling a plan that is past its first cycle therefore asks whether to **start fresh** from the current cycle, which moves `start_date` there and clears everything carried over (caps too), or to **keep counting**. `PATCH /plans/{id}/active` takes this as an optional `start_date`.
- A PiggyBank may be linked to one target in each plan, so two plans can save into the same accounts.

## Plan Report chart

Item kinds mean different things, so the chart never merges their names or colors: caps show **Cap** (gold) and **Spent** (pink), targets show **Target** (light blue) and **Saved** (blue), goal items show **Goal** (light green) and **Set aside** (green), and the tooltip names only the hovered item's own kind. The legend lists only the kinds the plan uses. Colors are the `--plan-*` tokens in `frontend/src/index.css`; over, behind, and met states are shown by the text in the list below the chart, not by recoloring bars.

## Period conversion

The pie chart shows **planned** shares only (actual spending charts live in Graph Analysis). Its dropdown converts every item's amount (per its own cycle) through their yearly total with 1 year = 12 months = 365 days and 1 week = 7 days (`PERIODS_PER_YEAR` in `frontend/src/utils/planningMath.ts`).

## Implementation and tests

- Backend: `backend/app/schemas/planning.py` (validation), `backend/app/api/v1/planning.py`; `backend/app/schemas/goal.py`, `backend/app/api/v1/goals.py`; tests in `backend/tests/test_planning_and_notes.py`, `backend/tests/test_goals.py`, and `backend/tests/test_migrations.py`.
- Frontend: `frontend/src/utils/planningMath.ts` (cycles, rollover report, pie slices, conversion), `frontend/src/pages/Planning.tsx`, `frontend/src/components/PlanEditorDialog.tsx` (create/edit dialog; items are one-line rows with one open at a time, a failed save opens the row that needs fixing, and the planned total stays in the footer), `frontend/src/components/PlanBudgetReport.tsx`, `frontend/src/components/PlanAllocationPie.tsx`, `frontend/src/components/Goals.tsx`, `frontend/src/components/GoalProgress.tsx`, `frontend/src/utils/goals.ts`; tests in `frontend/tests/planningMath.test.mjs` and `frontend/tests/goals.test.mjs`.
