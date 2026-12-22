# Financial planning spec

The **Financial Planning** feature (formerly Budget Planning; API paths and table names keep their old names; `/planning`, always available; legacy `users.monthly_planning_enabled` is kept unused) lets a user save multiple plans, turn individual plans on or off (`is_active`, at most one active at a time) without deleting them, cap what they spend and set what they save as parts of their income, and track both from a start date. Feature overview: [features-spec.md](features-spec.md#financial-planning-and-finance-notes).

## Data model

Stored by SQLAlchemy models in `backend/app/models/planning.py` (Alembic revisions `0004`–`0007` , `0011_savings_pockets`, and `0012_piggy_bank_target`):

| Table | Field | Meaning |
| --- | --- | --- |
| `monthly_plans` | `user_id` | Owner. Not unique: users can save multiple plans via `/api/v1/planning/plans` (`GET`/`POST /plans`, `PUT`/`DELETE /plans/{id}`, `PATCH /plans/{id}/active`); legacy `GET`/`PUT /api/v1/planning/plan` targets the active plan (falling back to the oldest). |
| | `name` | Plan name (default `My Plan`). |
| | `period` | The plan cycle: `daily`, `weekly`, `monthly`, or `yearly`. It sets the income period and the report's cycle navigator; new items start with it. |
| | `start_date` | First day of cycle 0, for the plan and every item. |
| | `income_mode`, `manual_income_minor` | `actual`: all income recorded in each plan cycle; `manual`: a fixed expected income per plan cycle, shown as the Income Goal. |
| | `is_active` | Whether this plan is currently enabled (`0` or `1`). Partial unique index `uq_monthly_plans_one_active_per_user` enforces at most one active plan per user while allowing all plans to be disabled without deletion. |
| `plan_allocations` | `name`, `sort_order` | One item. |
| | `kind` | `cap` ("at most", measured by spending) or `target` ("at least", measured by saving). |
| | `period` | The item's own cycle (`daily` … `yearly`), counted from the plan's `start_date`. |
| | `percentage` **or** `amount_minor` | Exactly one is set: a share of income, or a fixed amount per item cycle. |
| | `categories_json` | Caps only: the spending categories that count against the item (each category belongs to at most one cap). |
| | `piggy_bank_ids_json` | Targets only: the PiggyBanks whose balance the item grows. Each PiggyBank belongs to at most one target. Deleted PiggyBanks drop out of the list. |
| | `pocket_ids_json` | Targets only, instead of PiggyBanks: the savings targets (pockets) the item fills. A target sets exactly one of the two lists. |
| `piggy_banks` | `target_minor` | Unused and not exposed. An unreleased version set a target for a whole PiggyBank; the column stays because it may hold entered values. |
| `savings_pockets` | `piggy_bank_id`, `name` | One purpose inside one PiggyBank; names are unique per PiggyBank (ignoring case). Deleted with its PiggyBank. |
| | `initial_minor`, `goal_minor` | Starting amount and target, in the PiggyBank's currency. The API accepts no target; the form requires one. |
| `pocket_changes` | `day`, `amount_minor` | Net adjustment on one day (one row per pocket and day). A pocket holds its starting amount plus all its changes. |

A fixed amount requires `income_mode = manual`; its share is the amount converted to the plan period divided by the expected income. The total share of all items, caps and targets, cannot exceed 100%; the rest is **Unplanned**.

## Cycles

- Cycle `n` starts `n` periods after `start_date`: daily +n days, weekly +7n days, monthly and yearly keep the start's day of month, clamped to shorter months and always measured from the original start (a plan starting Jan 31 has cycles Feb 28, Mar 31, …).
- Plan cycles give the income base; each item runs its own cycles from the same start date. A percentage item's budget for one of its cycles is its share of the income base of the plan cycle that cycle starts in, converted to the item's period.
- The report counts through a report date: the selected plan cycle's last day, or today if earlier. Each item shows its own cycle containing that date.
- Entries before `start_date` are ignored. PiggyBank internal transfers are excluded from income and spending, as everywhere else.

## Plan contents and report

The page always shows a plan's **contents**: income, planned and unplanned share, the allocation pie, and each item's size and links. The **report** (cycle navigator, Plan Report chart, spending, income received, and each item's Spent / Saved) appears only while the plan is enabled and has started. Disabling a plan hides its report but deletes nothing.

## Income goal

With `income_mode = manual`, the expected income is shown as an **Income Goal**: the income received in the selected plan cycle against that amount (**Met**, **In progress**, or **Short** once the cycle has ended below it). It is not a target: it takes no share of the 100%, never carries into the next cycle, and never changes a budget, which always uses the goal amount. Plans on actual income have no goal; while they have no report, the pie shows shares without amounts.

## Caps: rollover

Every cycle of a cap adds its budget and subtracts spending in its linked categories. The running balance carries into the next cycle in both directions: unspent budget is added and overspending is deducted, so what is left equals the total budget minus the total spending since `start_date`. A cap with no linked categories accumulates its whole budget (money set aside).

## Targets: saving

PiggyBanks record where money really is, so a target never asks for a transfer just to be counted. **Saved** is the change in the total balance of its PiggyBanks during the cycle: every entry in minus every entry out, whatever its type, without money moved into or out of savings pockets in those PiggyBanks. Filling a pocket is therefore not another target's saving, and paying from a pocket does not undo it. Transfers between its own PiggyBanks count for nothing, including the currency difference. The figure therefore peaks after payday and is final only when the cycle ends. Two purposes kept in the same accounts cannot be told apart this way; use [savings targets](#savings-targets) for that. Like a cap's balance, the difference carries both ways: a shortfall is added to the next cycle's target and extra savings are deducted from it (never below 0; the rest keeps carrying and shows as **ahead**). Status: **Met** when nothing is left to save this cycle, **Behind** while a shortfall from earlier cycles remains, otherwise **In progress**.

## Savings targets

A savings target is money in one PiggyBank kept for **one purpose**: a name, what is saved now, and the amount to reach ("12,000 of 15,000 for the emergency fund"). The code, API, and tables call it a *pocket*. A PiggyBank can have any number of them, managed in the **Targets** tab of its own page (beside **Transactions**, which opens first) or in the **Targets** section of Financial Planning (once a plan exists); both show the same data. It is a label with a number, never an account:

- Targets never create or change transactions, and no entry form asks about them, so a PiggyBank always matches the real account.
- **Unassigned** = PiggyBank balance − all its targets' saved amounts, always calculated. Every entry only moves unassigned. When it goes below zero the page warns that savings have been used; the user decides which target to lower.
- The user edits the saved amount; the API stores the difference on the user's local day. The amount given at creation is money already there, so it is not a change.
- Within one plan no money counts twice: a savings target belongs to at most one item, and not alongside another item that counts its whole PiggyBank. Different targets of one PiggyBank may belong to different items.

### Plans fill them

A savings target belongs to the money, not to a plan, so it stays whichever plan is enabled. A plan item only says how much to add per cycle, and follows what its targets still lack:

- **Saved** is what was added to them during the cycle, converted to the display currency at the current rate. Changes on one day are netted first; a day that took money out counts as 0, because using the money for its purpose is not un-saving.
- **Need** is never more than they still lack. Once all are full the item is **Full**, asks for nothing, and its share moves to **Unplanned** in the shares and pie; a nearly full one takes a smaller share. The saved plan is not edited.
- Once the money is used, the item asks for its normal amount again. Full cycles and the amount used leave no debt; ordinary shortfalls still carry, up to what is lacking.
- Items that follow whole PiggyBanks, or a target without an amount, have no upper limit.
- When the enabled plan has filled a target, the page says so. No plan is switched automatically.
- Targets the viewed plan does not fill are shown among its items as set aside (**Kept**, **Below target**, or **Used** when the PiggyBank holds less than its targets). One that was full and dropped below asks to be refilled, naming the plan that fills it.

API: `GET`/`POST /api/v1/planning/pockets`, `PUT`/`DELETE /api/v1/planning/pockets/{id}`.

## Switching between plans

Conditional budgets ("fill the emergency fund first, then invest") are separate plans with one active at a time, not rules inside a plan.

- **Duplicate** opens the editor on an unsaved copy named `<name> copy`, disabled by default.
- A plan counts every cycle since its `start_date`, including cycles when it was disabled. Enabling a plan that is past its first cycle therefore asks whether to **start fresh** from the current cycle, which moves `start_date` there and clears everything carried over (caps too), or to **keep counting**. `PATCH /plans/{id}/active` takes this as an optional `start_date`.
- A PiggyBank may be linked to one target in each plan, so two plans can save into the same accounts.

## Plan Report chart

Caps and targets mean opposite things, so the chart never merges their names or colors: caps show **Cap** (gold) and **Spent** (pink), targets show **Target** (light blue) and **Saved** (blue), and the tooltip names only the hovered item's own kind. The legend lists only the kinds the plan uses. Colors are the `--plan-*` tokens in `frontend/src/index.css`; over, behind, and met states are shown by the text in the list below the chart, not by recoloring bars.

## Period conversion

The pie chart shows **planned** shares only (actual spending charts live in Graph Analysis). Its dropdown converts every item's amount (per its own cycle) through their yearly total with 1 year = 12 months = 365 days and 1 week = 7 days (`PERIODS_PER_YEAR` in `frontend/src/utils/planningMath.ts`).

## Implementation and tests

- Backend: `backend/app/schemas/planning.py` (validation), `backend/app/api/v1/planning.py`; `backend/app/schemas/pocket.py`, `backend/app/api/v1/pockets.py`; tests in `backend/tests/test_planning_and_notes.py`, `backend/tests/test_savings_pockets.py`, and `backend/tests/test_migrations.py`.
- Frontend: `frontend/src/utils/planningMath.ts` (cycles, rollover report, pie slices, conversion), `frontend/src/pages/Planning.tsx`, `frontend/src/components/PlanEditorDialog.tsx` (create/edit dialog; items are one-line rows with one open at a time, a failed save opens the row that needs fixing, and the planned total stays in the footer), `frontend/src/components/PlanBudgetReport.tsx`, `frontend/src/components/PlanAllocationPie.tsx`, `frontend/src/components/SavingsTargets.tsx`, `frontend/src/components/TargetProgress.tsx`, `frontend/src/utils/pockets.ts`; tests in `frontend/tests/planningMath.test.mjs` and `frontend/tests/pockets.test.mjs`.
