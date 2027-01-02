# Pending Cart, In-App Notifications, Recurring Schedules & Dark Mode

This document records the architecture, data-integrity invariants, and frontend engineering patterns behind four interconnected PiggyNest capabilities introduced in Alembic revision `0003_pending_notif_recurring`.

---

## 1. Pending Transactions ("Pending Cart")

### Problem & Motivation
Credit-card authorizations and online purchases often appear before the final settlement date (or final foreign-currency billed amount) is known. Recording them immediately in `transactions` would distort current balances, reports, and balance curves before money actually settles.

### Design: Dedicated Staging Table vs. Status Column
PiggyNest stores unconfirmed entries in a dedicated `pending_transactions` table (`backend/app/models/pending_transaction.py`) rather than adding a `status` flag to `transactions`:

- **Zero leakage into settled ledger invariants:** Every settled balance (`balance`), chart aggregation, numeric report, transfer-pair validator, and Excel backup query reads `transactions` and remains 100% unaffected by unconfirmed items.
- **Available Balance visibility (`GET /api/v1/piggy-banks/{pb_id}/balance`):** Alongside settled `balance` and `transaction_count`, the balance endpoint computes `pending_amount` (`SUM(amount_minor)` where `status == "pending"` and scoped to `current_user.id`), `pending_count`, and `available_balance` (`settled_minor + pending_minor` converted via `from_minor_units`) in integer minor units. The Dashboard Net Worth card, Dashboard PiggyBank cards, PiggyBank detail card, and CLI display both `Current Balance` and `Available Balance` together (including when pending is 0) while respecting `net_worth_hidden`.
- **Undecided dates:** `expected_date` is nullable (`YYYY-MM-DD` string), allowing users to stage charges before a settlement date exists.
- **Exact minor-unit storage:** Just like `transactions`, amounts use `amount_minor: BigInteger` via `to_minor_units` / `from_minor_units` to avoid IEEE-754 floating-point drift.

### Atomic Confirmation State Machine
`POST /api/v1/pending-transactions/{id}/confirm` executes inside a single SQLAlchemy transaction:
1. Validates user ownership and confirms `status == "pending"` (prevents double-confirmation with HTTP 400).
2. Allows final overrides for `date`, `amount`, `category`, `description`, and `piggy_bank_id` (defaulting `date` to `expected_date` or today).
3. Inserts the real `Transaction` row, flushes to obtain its `id`, sets `status = "confirmed"`, links `confirmed_transaction_id`, records `confirmed_at`, and writes an idempotent in-app `Notification` (`event_key = "pending_confirmed:{pending_id}"`).
4. Commits atomically — if any step fails, nothing is partially written.

### Moving a Settled Transaction Back to Pending
When editing a single non-PiggyBank-transfer transaction in `PiggyBankView.tsx`, switching the mode tab to **Pending** calls `POST /api/v1/transactions/{id}/convert-to-pending`. Inside one database transaction, the backend validates ownership and direction, clears any `PendingTransaction.confirmed_transaction_id` / `RecurringExecution.transaction_id` references to the settled row, creates a new `PendingTransaction` (`status = "pending"`) with the edited fields and optional `expected_date`, writes a `pending_created` notification, and deletes the settled `Transaction` row (reversing its effect on settled `balance` while keeping `available_balance` updated). PiggyBank transfers are rejected with HTTP 400.

---

## 2. In-App Notification Center (with Popup Letter Modal)

### Architecture & Idempotency
The `notifications` table (`backend/app/models/notification.py`) serves as the user's in-app inbox and is designed to share event semantics with future SMTP email alerts (e.g., monthly budget threshold notifications).

- **Stateful deduplication (`event_key`):** A composite unique constraint `UNIQUE(user_id, event_key)` guarantees that automated producers (recurring schedule runners, pending confirmation hooks, or future budget alerts) can call `create_notification(..., event_key=...)` safely across backend restarts or repeated API calls without ever creating duplicate letters.
- **Per-user scoping:** Every endpoint (`GET /api/v1/notifications`, `PUT /{id}/read`, `POST /read-all`, `DELETE /{id}`, `DELETE ?up_to={id}` for **Clear all**, which keeps anything newer than what the user saw) filters strictly by `current_user.id`.
- **Frontend Letter UX:** `NotificationCenterModal` displays unread count badges and a scannable inbox; clicking any item marks it read and opens a formatted popup letter view (`notification-letter-paper`) with kind tag, user-formatted date, multi-line body, and Back/Delete actions.

---

## 3. Recurring Transactions (Stateful & Idempotent)

Schedules are managed in **Ledger Queue > Recurring** (`/ledger-queue?section=recurring`, `frontend/src/components/RecurringPlans.tsx`), beside the **Pending** tab that receives their runs (`PendingQueue.tsx`), where everything about one can be edited at any time. Changes apply to future runs; posted and pending entries stay as they are. They are separate from financial plans, because only one plan is active at a time and switching plans must not stop a bill. Both add forms (the Dashboard's `AddTransactionDialog.tsx` and the PiggyBank page) and the transaction editor create the same schedules with one shared block, `RecurringFields.tsx`, which states the next run in a sentence before saving. If the schedule cannot be created, the entry added with it is removed again.

### Data Model
Three tables work together (`backend/app/models/recurring_rule.py`):
- **`recurring_rules`:** Stores the schedule template (`amount_minor`, `currency`, `type`, `category`, `description`), cadence (`frequency` in `daily | weekly | monthly | yearly`, `interval >= 1`), calendar-date bounds (`start_date`, `next_run_date`, optional `end_date`), and lifecycle `status` (`active | paused | stopped`).
- **`recurring_rule_accounts`** (`0015_recurring_accounts`): Which PiggyBanks pay (or receive) the schedule and how much each, in the schedule's currency. See [Accounts](#accounts-0015_recurring_accounts).
- **`recurring_executions`:** An append-only idempotency ledger with `UNIQUE(rule_id, scheduled_date, leg)`: one row per account, numbered by `leg`. Leg 0 always exists and a date with any row is never run again, even after the accounts change. Even if the server restarts mid-run or `run-due` is invoked multiple times, SQLite enforces at the schema level that a scheduled date can never be posted twice.
- **`transactions.recurring_rule_id`:** Nullable foreign key (`ON DELETE SET NULL`) linking generated transactions back to their rule so editing a transaction lets the user pause or stop future runs without deleting historical entries.

### Accounts (`0015_recurring_accounts`)
- A schedule has one or more accounts. Their parts have the amount's sign and add up to it exactly; each PiggyBank appears once. `POST` takes either `piggy_bank_id` (whole amount) or `accounts`; `PUT` with `accounts` replaces them all. Changing only the amount works while one PiggyBank pays; a split must say the new parts.
- A run creates one entry per account, all linked to the schedule. They are ordinary entries with their own `entry:<id>`, never a PiggyBank transfer. If any part needs confirmation, the whole run is staged, one pending item per account, each confirmed or deleted on its own.
- Deleting a PiggyBank keeps its schedules and their history in other PiggyBanks. An active schedule that no longer covers its amount is paused with a notification and cannot resume (HTTP 409) until its accounts cover it again (`is_covered`).
- A pending item can be confirmed from another PiggyBank. In another currency the charged amount must be entered, and the planned amount is kept as the original charge.

### Percentage of the Balance (`0016_recurring_balance_percent`)
A schedule can be sized by `balance_percent` instead of an amount, using the [shared calculation](architecture-spec.md#percentage-of-the-balance).
- **Worked out again at each run**, from the settled balance at the end of the run's scheduled date, including runs caught up later. A flexible-date run uses the first day of its period, when it is staged; the owner can change the amount on confirming.
- **Order:** all due runs go oldest date first, and on one date fixed amounts go before percentages, so a share counts what was due by then. A run still waiting in Pending does not count.
- **Zero:** when the share is 0.00 the run is recorded in `recurring_executions` without an entry, a `recurring_skipped` notification says so, and the schedule stays active. It is not retried.
- **One PiggyBank, its own currency.** Splitting or another currency is HTTP 400; choosing another PiggyBank changes the currency with it.
- **Storage:** `recurring_rules.balance_percent_micros` holds the signed percentage in millionths of one percent, null for a fixed amount; the rule's and account's `amount_minor` stay 0. `GET /recurring` returns `amount` as today's estimate. In `PUT`, sending `amount` or `balance_percent` replaces the other. Downgrading pauses these schedules, since older code would post 0.00.

### Merging Two Schedules
`backend/merge_recurring_schedules.py` moves a stopped or archived schedule's history into another and removes it, for a bill once tracked as two schedules because it changed PiggyBank. Transactions are otherwise unchanged. It refuses another user's schedules, an income/spending mix, and schedules that ran on the same date. Dry run by default; `--apply` commits. It runs migrations first.

### Calendar-Date Arithmetic (No Timezone / DST Drift)
All schedule dates are stored as ISO `YYYY-MM-DD` strings rather than UTC timestamps (`backend/app/domain/recurring.py`):
- **`advance_date(current, frequency, interval, anchor_day)`** advances purely in calendar space.
- **Month-end clamping with anchor preservation:** A monthly schedule anchored on the 31st advances `2026-01-31 → 2026-02-28 → 2026-03-31` (clamping February to 28/29 while the rule's `anchor_day = 31` restores March). Moving `next_run_date` to another day changes the anchor. Yearly schedules handle leap-day `Feb 29 → Feb 28` cleanly.

### Pause, Stop, Archive and Delete
- **Pause (`status = "paused"`):** Skips future due runs while retaining `next_run_date`; can be resumed later.
- **Stop (`status = "stopped"`):** Halts future runs until restarted (also set automatically when `next_run_date > end_date`).
- **Restart (`stopped → active`):** Continues on the schedule's own day from today on. Runs missed while it was stopped are not added, and an end date that has passed is removed.
- **Run now (`POST /api/v1/recurring/{id}/run-now`):** Records one extra run dated today for an active, paused, or stopped schedule, in the ledger or the Pending Cart like any other run. Status and next date stay as they are. A schedule runs at most once per date, so a second try, or a run already due today, returns HTTP 409.
- **Archive and restore:** Only stopped schedules have **Archive**. **Archived** lists them separately and **Restore** returns them to Recurring as stopped. `PUT /api/v1/recurring/{id}` accepts `stopped → archived` and `archived → stopped`, rejecting direct transitions between archived and active or paused with HTTP 409. Both actions preserve execution history and transaction links. The list API returns all statuses for statistics. Only active rules run.
- **Delete (`DELETE /api/v1/recurring/{id}`):** The editor offers Delete for active, paused, stopped and archived schedules. A confirmation names the schedule. Permanent deletion clears `transactions.recurring_rule_id`, so past entries remain in the ledger and count as one-time transactions in statistics.
- **Initial-entry attachment:** When a user creates a transaction with "Repeat automatically" enabled, the frontend passes `initial_transaction_id` to `POST /api/v1/recurring`, recording `start_date` in `recurring_executions` and advancing `next_run_date` by one interval so the first occurrence is never double-posted.
- **Converting an existing transaction during edit:** When editing a single non-PiggyBank-transfer transaction that does not already belong to a rule, switching the mode tab to **Recurring** in `PiggyBankView.tsx` calls `POST /api/v1/transactions/{id}/convert-to-recurring`. It atomically updates the settled transaction, creates the `RecurringRule`, attaches `transactions.recurring_rule_id`, and records the initial `RecurringExecution` for `start_date` so future runs proceed without duplicating that entry. Transactions already linked to a recurring rule disable the **Recurring** tab and show the current status in **One-time** mode. Active schedules can be paused or stopped there, and paused schedules can be stopped.

### Picked Day, Confirm-Each-Run and Flexible-Date Schedules (`0009_recurring_confirm_flexible`)
- **When due:** the add forms offer one choice: **Add by itself** (neither flag), **Ask me first** (`requires_confirmation`), or **Ask me, date varies** (`flexible_date`). Another currency removes the first.
- **Picked day:** a schedule's day is chosen in the add form or the schedule editor, not taken implicitly from the entry date: day 1–28 for monthly (every month has it, so no run is moved), Monday–Sunday for weekly, month and day for yearly (never 29 February). `frontend/src/utils/recurrence.ts` turns the pick into `start_date` inside the entry's own period (month, Monday-to-Sunday week, or year); the backend's anchor-day arithmetic then repeats from it. The editor shows the resulting next run, which is never before today (`nextRunOn`). Older rules anchored on the 29th–31st keep the month-end clamping above.
- **`requires_confirmation`:** every run is staged in the Pending Cart with the rule's amount (or, across currencies, an estimate) instead of being posted. Forced on for cross-currency and flexible-date rules; optional for same-currency bills whose amount varies.
- **`flexible_date`:** the real date varies, so no day is picked: each run is staged on the first day of its period (the 1st, Monday, or 1 January; `period_start`), and `0015` moved existing schedules there. A schedule switched to this while still due in the current period is staged at once. The pending item's `expected_date` stays empty, the API exposes the run's `recurring_scheduled_date` so the Ledger Queue shows "Dec 2026 run · date undecided", and the confirm form starts with an empty date so the real charge date must be entered; the posted transaction carries that date. Implies `requires_confirmation`.
- An entry added together with a new schedule is still posted as that period's run (`initial_transaction_id`), except across currencies, where nothing is posted until confirmed. Both flags default to false, so existing rules keep posting automatically.

### Reminders (`0019_recurring_reminders`)
- `recurring_rules.remind_days` (1–30, null by default) is how many days before a run to notify the owner in the app; nothing is sent to a phone or by email. **Remind me** sets it in the add forms and the schedule editor, and `PUT` with null turns it off.
- `GET /api/v1/notifications` adds due reminders (`remind_upcoming`) before listing, so they appear whenever the bell refreshes. Only active, fully covered schedules with a later next run count. The amount shown is today's estimate.
- Each run is announced once: `reminded_run_date` remembers it, so clearing the notification does not bring it back. Moving the next run to another date allows a new reminder.

### Attaching Reviewed History to a New Schedule
`backend/attach_recurring_history.py` (logic in `backend/app/domain/recurring_history.py`, tested in `backend/tests/test_recurring_history.py`) turns owner-reviewed past transactions into a new schedule's history: it creates the rule (its `start_date` fixes the anchor day; `next_run_date` is the first future run; `--status stopped` archives an ended schedule) and gives each listed transaction `recurring_rule_id` plus a `RecurringExecution` on its own date. Amounts are never changed. It refuses another user's entries, PiggyBank transfers, entries already in a schedule, entries on or after `next_run_date`, and two entries on one date. Options `--currency`, `--requires-confirmation`, and `--flexible-date` set the new rule's flags. `--balance-percent` replaces `--amount`, and `--interval` repeats every N periods. Dry run by default; `--apply` commits. It runs migrations first, so point it only at a database you mean to upgrade.

### Cross-Currency Schedules via the Pending Cart (`0008_cross_currency_recurring`)
A schedule can be charged in a currency other than its PiggyBank's (e.g. an NTD 1,000 insurance premium paid from an SGD PiggyBank). The bank's final amount depends on its own rate on the day, so these runs are never posted automatically:

- **Rule:** `recurring_rules.currency` is the currency of `amount_minor` and of every account's part. The currency beside the amount sets it while the add form is on **Recurring**; a cross-currency rule is created without an initial transaction, so its first occurrence also goes to the Pending Cart. `initial_transaction_id` with a foreign currency is rejected (HTTP 400).
- **Due run:** `process_due_recurring_rules` stages a `PendingTransaction` with `original_amount_minor` / `original_currency` (the foreign charge), `amount_minor` = an **estimate** in the PiggyBank currency from the user's rate in effect (`backend/app/domain/fx.py`, through NTD), `expected_date` = the scheduled date, and a `recurring_pending` notification. The `RecurringExecution` row records `pending_transaction_id`, so `UNIQUE(rule_id, scheduled_date)` still prevents double staging. With no saved rate the whole run stays due until one exists.
- **Confirm:** like a cross-currency PiggyBank transfer, the owner enters the PiggyBank-currency amount the bank actually charged; the Ledger Queue shows the implied rate as a check. The posted `Transaction` keeps `original_amount_minor` / `original_currency`, links `recurring_rule_id`, and fills the execution's `transaction_id`. Its sign must match the original charge. `amount_minor` is then fixed: balances and reports sum only it, and later rate edits never change it. Deleting a staged item skips that occurrence for good.
- **Estimates:** `GET /recurring` returns `currency` and, for each account in another currency, `estimated_amount` at the rate in effect; the Recurring section labels it "(estimate)".
- **Display:** transaction rows show the original charge and implied rate under the amount; Graph Analysis's **Recurring Schedules** report can switch between the analysis currency and the charged currency.

---

## 4. Dark Mode (Soft Dark-Plum Theme)

### Token Architecture
PiggyNest uses semantic CSS custom properties in `frontend/src/index.css`:
- `:root` defines the default Light (Soft Pastel) palette: a soft pink page with off-white panels rather than pure white, which was too bright. The page color is repeated in `index.html`, `ThemeContext.tsx`, and `manifest.webmanifest`; change them together.
- Confirmation windows (`ConfirmModal.tsx`) render on `document.body`, because a panel's blur or a page's entry animation would otherwise center them on that element instead of the screen.
- `[data-theme="dark"]` overrides the same variables with a **Soft Dark-Plum** palette (`#1a131d` / `#251b2a` / `#312437` backgrounds, `#f5edf7` / `#cbb8d0` text, `#ff8da1` coral-pink accent, `#ffd166` gold coin) derived directly from the dark-plum favicon (`frontend/public/piggynest.svg`).
- Chart tokens (`--chart-tooltip-bg`, `--chart-grid`, `--chart-axis`, `--chart-area-fill`) ensure Recharts tooltips and grids adapt automatically without hardcoded white backgrounds.

### Zero-Flash Persistence (FOUC Prevention)
- `ThemeProvider` (`frontend/src/context/ThemeContext.tsx`) persists the user's choice under `localStorage['piggynest-theme']` and updates `document.documentElement[data-theme]` plus `<meta name="theme-color">`.
- A tiny synchronous inline `<script>` in `frontend/index.html` reads `localStorage['piggynest-theme']` before React mounts, eliminating any light-mode flash on page reload.
- Users can toggle themes from the menu (`AppNav`), the Login screen, or `Settings → Display → Appearance`.

---

## 5. Schema Migration Safety (`0003_pending_notif_recurring`)

- **Alembic batch mode:** `render_as_batch=True` allows SQLite to add `transactions.recurring_rule_id` with an index and foreign key cleanly, and `downgrade()` reverses all four tables and the column cleanly.
- **Pre-Alembic database bridging (`backend/app/db/migrations.py`):** `_bring_pre_alembic_db_to_baseline` restricts `Base.metadata.create_all` to the six `0001_initial_schema` baseline tables (`BASELINE_TABLES`), ensuring legacy pre-Alembic databases stamp cleanly at `0001` and then advance sequentially through `0002` and `0003` without table-already-exists collisions.
