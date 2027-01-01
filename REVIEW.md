# REVIEW

Completed work awaiting human review. Unfinished work is in [TODO.md](TODO.md); ids and task rules are in [TODO.md](TODO.md#task-rules).

- Move an entry whole from `TODO.md` with its id; tick each deliverable and say what was delivered and where, or leave it unticked with the reason. Do not rewrite what was promised.
- Only the owner ticks the top checkbox; the agent then removes the entry. Address any `**Feedback:**` line first.
- Entries recorded before the id format kept only what was delivered, so their Context and Acceptance are marked Not recorded.

## Awaiting review

- [ ] T-069 Start PiggyNest with one command
  - **Context:** Everyday use needed one terminal for the backend and another for the pages.
  - **Acceptance:** One command starts both for the computer and the phone, and Ctrl-C leaves nothing running. The separate commands still work.
  - **Deliverables:**
    - [x] `start.py`, with the standard library only; if one part stops, so does the other, and a used port or missing install is explained.
  - **Evidence:** `backend/tests/test_start.py`; started, stopped, and broken on purpose with a throwaway database on other ports.
  - **Review focus:** The computer's address becomes `http://127.0.0.1:4174`, where the browser asks for the email and password once more.

- [ ] T-068 Recurring in the Dashboard's Add Transaction, and a clearer schedule block
  - **Context:** The Dashboard dialog had no Recurring, and the PiggyBank form asked for the currency twice, cut off names on phones, and did not say what would happen.
  - **Acceptance:** Both add forms start the same schedules, and say when the next run is and what it does before saving.
  - **Deliverables:**
    - [x] One shared block: repeat, day, what happens when due, end date, and a sentence with the next run.
    - [x] One currency choice, beside the amount.
    - [x] A schedule that cannot be created no longer leaves its entry behind.
  - **Evidence:** 204 backend tests, frontend node tests, lint, and build; browser checks on a throwaway database on desktop and at 375px.
  - **Review focus:** The Dashboard dialog offers money amounts only; a percentage of the balance is on the PiggyBank page.

- [ ] T-067 Clear all notifications
  - **Context:** Notifications could only be deleted one by one.
  - **Acceptance:** One button, after a confirmation, deletes every notification shown; transactions and Pending are untouched.
  - **Deliverables:**
    - [x] Clear all in the notification window; a notification that arrives meanwhile is kept.
  - **Evidence:** 204 backend tests, frontend lint and build; browser check on a throwaway database at 375px.
  - **Review focus:** None beyond trying it.

- [ ] T-066 Restart a stopped schedule, and run one now
  - **Context:** A stopped schedule could only be archived, and nothing could trigger a run on demand.
  - **Acceptance:** A stopped schedule can continue without adding the runs it missed; any schedule can be run once today without moving its next date.
  - **Deliverables:**
    - [x] Restart and Run now on the schedule cards, and in the CLI (option 2 with `active`, and option 6).
  - **Evidence:** 204 backend tests, frontend node tests, lint, and build; browser checks on a throwaway database at 375px.
  - **Review focus:** Run now is an extra run: the next scheduled run still happens.

- [ ] T-065 Use PiggyNest from the phone over Tailscale, with the computer on
  - **Context:** The first step of T-009, chosen by the owner on 2027-01-01.
  - **Acceptance:** With the computer on, the owner can sign in, browse, and add a transaction from the phone. The address does not open outside the tailnet, and the desktop workflow is unchanged.
  - **Deliverables:**
    - [x] One address — `npm run phone` serves the built pages and passes `/api` on, answering only the host names listed in `frontend/.env`.
    - [x] Installable — manifest and icons; an ended session returns to the unlock page.
    - [x] Steps and limits — `docs/workflows/phone-access-workflow.md`.
  - **Evidence:** Unlisted host names get 403; the HTTPS address answers from the computer; every page checked at 375px for sideways overflow. Not tried on a real phone.
  - **Review focus:** Open it on the phone, add it to the home screen, and add a transaction.

- [ ] T-064 Unlock with only the password
  - **Context:** The owner planned this together with Vellichor's unlock dialog, but it was never recorded here.
  - **Acceptance:** A browser that has been used before asks only for the password; the first use asks for a password and its confirmation.
  - **Deliverables:**
    - [x] Unlock page — remembers the last account's email and username in that browser, with Use another account to switch; Logout on the Dashboard is now Lock.
    - [x] First use — a PiggyNest without accounts opens setup directly and goes to the Dashboard after it. Email stays because it identifies the account and receives password resets.
  - **Evidence:** Backend tests, frontend node tests, lint, and build; browser checks on a throwaway database at desktop width and 375px.
  - **Review focus:** Whether setup should ask for less than username, email, and password.

- [ ] T-063 Rename and delete categories in Settings
  - **Context:** The browser could not rename or delete a category, and renaming left older entries under the old name.
  - **Acceptance:** A rename reaches every entry; deleting a category in use first asks where its entries go; no transaction, amount, or balance is lost.
  - **Deliverables:**
    - [x] Settings → Categories — rename and delete beside each income-and-spending checkbox; the CLI asks the same question before deleting.
    - [x] One change everywhere — transactions, pending items, recurring schedules, and plans move together (`backend/app/domain/category_changes.py`).
  - **Evidence:** 195 backend tests, frontend node tests, lint, and build; browser checks on a throwaway database at desktop width and 375px.
  - **Review focus:** Rename a category, then delete one that is in use.

- [ ] T-062 Add a transaction from the Dashboard
  - **Context:** Adding an entry needed the PiggyBank's page to be opened first.
  - **Acceptance:** The PiggyBank can be chosen while adding, without leaving the Dashboard.
  - **Deliverables:**
    - [x] Add Transaction dialog — one-time, pending, and PiggyBank transfers, including between currencies; starts on the PiggyBank used last.
  - **Evidence:** Frontend lint and build; browser checks on a throwaway database at desktop width and 375px.
  - **Review focus:** Whether recurring schedules are missed here; they stay on the PiggyBank page.

- [x] T-061 Choose which categories count as income and spending
  - **Context:** Money that only passes through, such as loans or money held for someone, inflated income and spending.
  - **Acceptance:** The user can leave any category out of income and spending in Settings; balances keep every transaction; no category name is assumed.
  - **Deliverables:**
    - [x] Setting — Settings → Income and spending, and option 4 in the CLI's category menu. Stored per category (`0018`), on by default, kept in Excel backups.
    - [x] One rule for every total — charts, Reports, recurring totals, plans, CLI reports, and `/statistics` read `counts_in_totals` from the transaction.
  - **Evidence:** 190 backend tests, frontend node tests, lint, and build; browser checks on a throwaway database at 1024px and 375px.
  - **Review focus:** Whether Settings is easy to find, and that renaming a category makes its older entries count again.

- [ ] T-012 Limits in plans, and goals linked to the enabled plan
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Limits in plans, and goals linked to the enabled plan — Caps take an optional limit (`0017`); budget above it is shown as free to save. All items share one 100% total. Enabling a plan creates or links its goals, and each cycle offers the planned amount to confirm.
  - **Evidence:** Backend and node tests, lint, build; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Whether confirming once per cycle is easy enough.

- [x] T-013 "Reserved" for goal money
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] "Reserved" for goal money — The Dashboard line "Goals" and the Goals section's "Set aside" are now both "Reserved". The figure is unchanged: it was already the money saved, not the amount to reach. "Set aside" remains in plan reports for what a cycle added.
  - **Evidence:** Node tests that the amount to reach never changes the figure; backend tests, frontend lint and build; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Whether the wording is clear at a glance.

- [x] T-014 Amounts as a percentage of the balance
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Amounts as a percentage of the balance — `% of balance` is a unit in Add New Transaction (one-time, recurring, pending, transfers), New Recurring, and the CLI (`1.5%`). Recurring schedules work it out from the balance at each run (`0016`).
  - **Evidence:** 179 backend tests, frontend lint, build, and node tests; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** An entry dated in the past uses the balance of that day, not today's; runs with a zero or negative balance are skipped with a notification.

- [ ] T-015 Recurring schedules as editable plans with split PiggyBanks
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Recurring schedules as editable plans with split PiggyBanks — Ledger Queue > Recurring edits everything about a schedule, including posting automatically or waiting in Pending and fixed amounts split between PiggyBanks (`0015`). Varying dates are staged on the first day of the period. Pending items can be confirmed from another PiggyBank. Deleting a PiggyBank pauses its schedules instead of deleting them. `merge_recurring_schedules.py` joins two schedules' history.
  - **Evidence:** 148 backend tests, frontend lint, build, and node tests; vault changes rehearsed on a copy with every transaction identical; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Edit Rental, split it, and confirm the January runs in Pending.

- [x] T-016 Goals across PiggyBanks, separate from targets
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Goals across PiggyBanks, separate from targets — Goals replace the targets inside a PiggyBank. Each has its own currency, saved amount, and amount to reach, belongs to no PiggyBank, and is managed in Financial Planning > Goals; the Dashboard shows set-aside and unassigned money. In a plan a goal is its own item with a separate total, so PiggyBank targets can still use the full 100%. The PiggyBank page keeps only Transactions. Migration `0013` keeps amounts and history and turns targets on pockets into goal items.
  - **Evidence:** 136 backend tests (including old backups), frontend lint, build, and node tests; migration rehearsed on a vault copy with identical ledger, plans, and notes; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Check the Emergency Fund goal item in Monthly Financial Plan.

- [ ] T-017 Income categories and round close buttons
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Income categories and round close buttons — Plan Settings can choose which categories count as income, for actual and expected income; none chosen counts all, as before (`0014`). Dialog close buttons are round. The editor shows how much the choice counted over the last cycle length, Income and Expected Income line up, and "Income Goal" is now "Expected Income" ("Income Received" in the report). PiggyBank targets point to the Goal type for saving toward a purpose.
  - **Evidence:** Backend and node tests; browser check with only Salary counted.
  - **Review focus:** Choose Salary in your plans.

- [ ] T-018 Plans as cards
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Plans as cards — The small plan tabs and the separate toolbar are now one Plans panel: a card per plan (name, status, cycle, start date, items, planned share), sorted by name, with the selected plan's actions below. The "Switch to" button is gone because the cards do the same.
  - **Evidence:** Frontend lint, build, and node tests; browser checks on a throwaway database at 1440px (dark, light) and 375px (dark).
  - **Review focus:** Whether the cards are prominent enough with your two plans.

- [ ] T-019 Plan contents separated from the report, and expected income
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Plan contents separated from the report, and expected income — A disabled or not-yet-started plan shows only its contents (income, shares, pie, items). The report appears once the plan is enabled and has started. Expected income now shows what was received, what is left, and whether a finished cycle ended short; it never changes budgets or carries over.
  - **Evidence:** Frontend lint, build, and node tests; browser checks on a throwaway database at 1440px and 375px (dark) with enabled, disabled, future, and actual-income plans.
  - **Review focus:** Check Monthly Financial Plan while it is disabled.

- [x] T-020 Financial Planning: new name, balance-based targets, surplus carry-over, and switching between plans
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Financial Planning: new name, balance-based targets, surplus carry-over, and switching between plans — Budget Planning is now called Financial Planning in the app. A target's Saved is the balance change of its PiggyBanks instead of transfers into them. Targets carry extra savings as well as shortfalls; **Duplicate** copies a plan into the editor; enabling a plan past its first cycle asks whether to start fresh or keep counting.
  - **Evidence:** 122 backend tests, frontend lint, build, and node tests; browser checks on a throwaway database at 1440px and 375px, dark only.
  - **Review focus:** Switch between your two plans and check the carried amounts.

- [ ] T-021 Plan Report: separate names and colors for caps and targets
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Plan Report: separate names and colors for caps and targets — Cap / Spent (gold, pink) and Target / Saved (two blues) replace the merged `Cap / Target` and `Spent / Saved`, in the bars, legend, and tooltip. The left / over / met amounts in the list now show their status colors, which were missing before.
  - **Evidence:** Frontend lint, build, and node tests; browser checks on a throwaway database, dark and light at 1440px, dark at 375px, with an overspent cap and a negative target.
  - **Review focus:** Compare a cap and a target in your own plan.

- [ ] T-022 Compact Budget Plan editor and aligned plan cards
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Compact Budget Plan editor and aligned plan cards — Plan items and settings collapse to one-line summaries, with one item open at a time and Total Planned fixed in the footer. The 50 / 30 / 20 starter is offered only while a plan has no items. Status labels stay in the top-right corner of each card, a negative saved amount no longer fills the progress bar, and the plan toolbar wraps on phones.
  - **Evidence:** Frontend lint, build, and node tests; browser checks on a throwaway database at 1440px, 1200px, and 375px (create, edit, validation, save, Esc).
  - **Review focus:** Edit a real plan with several items and save; check the cards under This Cycle.

- [ ] T-023 Daily web exchange rates with per-currency manual rates
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Daily web exchange rates with per-currency manual rates — Rates refresh once a day from Frankfurter; a rate saved in Settings or the CLI wins until the user switches back to the web rate. Settings, hover text, and the CLI show each rate's source and date. The old 24.00 SGD starting rate is now only a fallback.
  - **Evidence:** Backend suite (122 tests, no network); frontend lint, build, and node tests; migration `0010` rehearsed on a copy of the vault (rates and transactions unchanged); live fetch and Settings checked at 1440px and 375px on a throwaway database.
  - **Review focus:** In Settings, save your own rate, then choose `Use web rate`. Check whether the saved EUR rate of 23.5 (web: about 35.4) is intended.

- [ ] T-024 Finance Notes dialog and Budget Plan editor dialog
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Finance Notes dialog and Budget Plan editor dialog — The pig menu opens Finance Notes in a dialog (`NotesDialog`, sharing `NotesWorkspace` and `NotesProvider` with the `/notes` page) and unsaved drafts are kept. Creating or editing a budget plan opens `PlanEditorDialog`; with no plans, the page shows an empty state instead of an open form.
  - **Evidence:** Frontend lint, build, and node tests; backend suite; browser checks on a throwaway database at 1440px and 375px.
  - **Review focus:** Write a note over a PiggyBank page, close and reopen the dialog, then edit a real plan and try leaving with unsaved changes.

- [x] T-025 Available Balance (`Current Balance + Pending`) across API, Dashboard, PiggyBankView, and CLI
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Available Balance (`Current Balance + Pending`) across API, Dashboard, PiggyBankView, and CLI — delivered as follows:
      - **Backend (`backend/app/api/v1/transactions.py`):** Extended `GET /api/v1/piggy-banks/{pb_id}/balance` with integer-minor-unit `pending_amount`, `pending_count`, and `available_balance` (`settled_minor + pending_minor`), scoped strictly to `current_user.id` and `status == "pending"`, while keeping settled `balance`, charts, reports, and Excel backup queries untouched.
      - **Frontend (`frontend/src/types/index.ts`, `frontend/src/pages/PiggyBankView.tsx`, `frontend/src/pages/Dashboard.tsx`, `frontend/src/index.css`):** Always displays `Available Balance` alongside `Current Balance` (and `Available Net Worth` alongside `Total Net Worth`) with a net pending summary (`Pending: ±... (N item/items)` or `No pending items`), currency conversion sublines, and `net_worth_hidden` privacy masking across desktop and mobile.
      - **CLI (`cli.py`):** Updated `list_piggybanks()` to print per-bank `Available:` and combined `Available Net Worth` alongside `Total Net Worth` while preserving existing `Balance:` and `Total Net Worth` formatting.
      - **Documentation & Tests:** Updated `docs/specs/pending-notifications-recurring-theme-spec.md`, extended `backend/tests/test_pending_notifications_recurring.py` (including PiggyBank transfers, bank transfers, reassignment, deletion, and cross-user isolation), and extended `backend/tests/test_cli.py`.
  - **Evidence:** Backend pytest suite, `cd frontend && npm run lint && npm run build`, and Node `ledgerAnalytics` / `reportMath` tests passed; browser visual verification awaits human review.
  - **Review focus:** Check `Current Balance` + `Available Balance` side-by-side layout on Dashboard Net Worth, Dashboard PiggyBank cards, and PiggyBankView (desktop & mobile, light & dark modes) with 0 pending items and with multiple pending items; toggle `Hide Net Worth` in Dashboard to verify pending net worth totals are masked too.

- [x] T-026 Pending Cart (delayed transactions), In-App Notification Center (popup letters), Recurring Transactions, Soft Dark-Plum Dark Mode, and Architecture Docs
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Pending Cart (delayed transactions), In-App Notification Center (popup letters), Recurring Transactions, Soft Dark-Plum Dark Mode, and Architecture Docs — delivered as follows:
      - **Database & Migration (`0003_pending_notif_recurring`):** Added `pending_transactions`, `notifications` (with `(user_id, event_key)` uniqueness for idempotency), `recurring_rules`, `recurring_executions` (with `(rule_id, scheduled_date)` uniqueness), and `transactions.recurring_rule_id`. Scoped pre-Alembic baseline bridging in `backend/app/db/migrations.py` to `BASELINE_TABLES` so legacy databases upgrade cleanly through `0002` and `0003`.
      - **Backend APIs:** Added user-scoped routers `/api/v1/pending-transactions` (stage with optional undecided date, edit, atomic confirm with final date/amount overrides, delete), `/api/v1/notifications` (list + unread count, mark read, mark all read, delete), and `/api/v1/recurring` (create with optional `initial_transaction_id`, list, edit/pause/resume/stop, idempotent `run-due`, delete preserving history). Added `backend/app/domain/recurring.py` with calendar-date math (month-end anchor clamping & leap-year handling) and `backend/app/domain/notifications.py`.
      - **Frontend UI & Dark Mode:** Added `HeaderQuickTools` (ordering `[Notifications]` · `[Ledger Queue]` · `[Dark Mode]` · `[Settings / Logout]` from inner to rightmost edge) on Dashboard and PiggyBankView, `ScheduledActivityModal` (`Ledger Queue`, with `Pending` and `Recurring` tabs showing clear PiggyBank ownership badges), and `NotificationCenterModal` (with popup letter view). Replaced the checkboxes in `PiggyBankView`'s Add New Transaction form with 3 segmented tabs (`One-time` / `Recurring` / `Pending`), plus inline Pause/Stop schedule controls when editing recurring-generated entries. Added Soft Dark-Plum `[data-theme="dark"]` palette in `frontend/src/index.css`, `ThemeContext` with `localStorage` persistence, FOUC-prevention script in `frontend/index.html`, Login toggle, and Settings → Display → Appearance selector.
      - **Documentation:** Documented technical architecture, invariants, and design choices in `docs/specs/pending-notifications-recurring-theme-spec.md` and linked it from `docs/specs/features-spec.md`.
  - **Evidence:** Backend pytest suite passed (78 tests, including `test_pending_notifications_recurring.py` and `test_migrations.py`); `cd frontend && npm run build && npm run lint` passed with zero errors.
  - **Review focus:** Stage a delayed payment with no date in Pending Cart (confirm balance stays unchanged until confirmed), open Notifications and click an item to read the popup letter, create a recurring transaction and test Pause/Stop from both the editor and Recurring Schedules modal, and toggle Dark Mode across Login, Dashboard, PiggyBankView, Analysis, Reports, and Settings.

- [ ] T-027 Daily / Monthly / Yearly view scale selector for Graph Analysis
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Daily / Monthly / Yearly view scale selector for Graph Analysis — Added a `Daily` / `Monthly` / `Yearly` view scale selector to both Combined Graph Analysis (`frontend/src/components/StatisticsCharts.tsx`) and Single-PiggyBank Graph Analysis (`frontend/src/pages/PiggyBankView.tsx`). Combined Graph Analysis now includes `Daily` alongside `Monthly` and `Yearly` with `minTickGap={24}` and clean hover-only dots on the balance curve. Single-PiggyBank Graph Analysis now switches both the main AreaChart (preserving the proportional time axis on `Daily` and using formatted period ticks on `Monthly` / `Yearly`) and the summary BarChart (`Daily Summary` / `Monthly Summary` / `Yearly Summary`, with currency-formatted tooltips). Extended `frontend/tests/ledgerAnalytics.test.mjs` to assert `day`, `month`, and `year` aggregation.
  - **Evidence:** `cd frontend && npm run build && npm run lint` passed; `node tests/ledgerAnalytics.test.mjs` and `node tests/reportMath.test.mjs` passed.
  - **Review focus:** Switch between `Daily`, `Monthly`, and `Yearly` on both Combined Graph Analysis and a single PiggyBank's Graph Analysis; verify X-axis labels, tooltips (following your Settings date format), and the BarChart heading/values update together cleanly.

- [ ] T-028 Pin PiggyBanks to the front of Dashboard and PiggyBank lists
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Pin PiggyBanks to the front of Dashboard and PiggyBank lists — Added `piggy_banks.is_pinned` via Alembic revision `0002_add_piggy_bank_pin`, ordered `GET /api/v1/piggy-banks` by `is_pinned DESC, id ASC`, and added `PUT /api/v1/piggy-banks/{pb_id}/pin` (scoped to the authenticated user). Added an accessible Pin/Unpin icon button and subtle highlight on each Dashboard PiggyBank card (`frontend/src/pages/Dashboard.tsx`, `frontend/src/index.css`) so frequently used accounts (such as UOB) stay at the front of the carousel.
  - **Evidence:** Backend pytest suite passed (including new pin ordering, cross-user isolation, and `0002_add_piggy_bank_pin` migration tests in `backend/tests/test_piggy_banks.py` and `backend/tests/test_migrations.py`); `cd frontend && npm run build && npm run lint` passed.
  - **Review focus:** Pin a PiggyBank near the end of the Dashboard carousel, confirm it jumps to the front with a filled pin icon and persists after reload, then unpin to confirm order restores.

- [ ] T-029 Transaction Type filter, keyword search, and bulk actions (change category & bulk delete)
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Transaction Type filter, keyword search, and bulk actions (change category & bulk delete) — delivered as follows:
      - Added a multi-select **Types** filter (`Expense`, `Income`, `PiggyBank Transfer`, `Bank Transfer Out`, `Bank Transfer In`, plus legacy types when present) using the shared `FilterPicker`, and a **Search** input matching description, category, `#ID`, and amount in `frontend/src/pages/PiggyBankView.tsx`. `Clear filters` resets Type, Category, Search, Sort, Date range, and selection.
      - Added atomic backend endpoints `POST /api/v1/transactions/bulk-category` and `POST /api/v1/transactions/bulk-delete` in `backend/app/api/v1/transactions.py` (user-scoped; bulk category normalizes category names and rejects PiggyBank transfers whose directional labels are fixed; bulk delete atomically removes both sides of any PiggyBank transfer).
      - Added a `Select` / `Done` toggle button beside `Add Transaction` so checkboxes stay hidden in normal browsing; entering Select mode reveals row checkboxes, page select-all, "Select all matching", and the themed bulk action bar in `frontend/src/pages/PiggyBankView.tsx` and `frontend/src/index.css` (with explicit PiggyBank transfer pair warning in the delete confirmation modal and mobile grid alignment). Also fixed the missing `.block` CSS utility so the Dashboard `Create PiggyBank` form stacks the `Currency` label cleanly above its dropdown.
  - **Evidence:** Backend pytest suite passed (including new bulk category, bulk delete, transfer pair, bank transfer, and cross-user isolation tests in `backend/tests/test_transactions.py`); `cd frontend && npm run build && npm run lint` passed.
  - **Review focus:** Combine Types, Categories, Search, and Date filters on a PiggyBank; select multiple rows to change category or delete (including a PiggyBank transfer to verify the pair warning and atomic balance update).

- [ ] T-030 Upgraded PiggyNest browser favicon (Option C: dark-plum & coral-pink geometric piggy with gold coin)
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Upgraded PiggyNest browser favicon (Option C: dark-plum & coral-pink geometric piggy with gold coin) — Replaced the plain line-art favicon in `frontend/public/piggynest.svg` with the owner-selected Option C design: a dark-plum gradient squircle (`#5c4760` → `#352838`) with a coral-pink piggybank silhouette and gold coin accent for crisp readability at 16px browser tab sizes on both light and dark themes.
  - **Evidence:** `cd frontend && npm run build && npm run lint` passed; `dist/piggynest.svg` reflects the updated asset.
  - **Review focus:** Refresh the browser tab (hard refresh if cached) and confirm the icon looks sharp in light and dark tab bars.

- [ ] T-031 Batch 1 engineering optimizations (Alembic migrations, config & legacy cleanup, frontend code splitting, and docs)
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Batch 1 engineering optimizations (Alembic migrations, config & legacy cleanup, frontend code splitting, and docs) — delivered as follows:
      - Added Alembic (`alembic>=1.13.0,<2.0.0`) with `backend/alembic.ini`, `backend/migrations/env.py` (`render_as_batch=True`), baseline revision `0001_initial_schema`, and `backend/app/db/migrations.py` (`run_migrations`) replacing startup `create_all` and inline `ALTER TABLE` blocks while safely bridging pre-Alembic SQLite databases without data loss. Removed obsolete `backend/migrate_db.py` and `backend/migrate_db_v3.py`.
      - Consolidated configuration in `backend/app/core/config.py` around environment variables and `backend/.env` (removing unused `PyYAML`/Google Drive settings, dead `backend/app/core/config.yaml`, four unimported legacy CSV/pandas domain modules, and the empty root `requirements.txt`).
      - Split all frontend routes and `SettingsDialog` in `frontend/src/App.tsx` with `React.lazy` and `Suspense`, shrinking the initial entry JS chunk from `756.20 kB` (`231.04 kB` gzip) to `275.87 kB` (`91.10 kB` gzip) (-63.5% raw / -60.6% gzip) and eliminating the Vite >500 kB chunk warning.
      - Documented background, rationale, benefits, impact, and measured results in `docs/tech/engineering-optimizations.md` and updated the engineering backlog (since merged into `TODO.md`).
  - **Evidence:** Backend pytest suite passed (72 tests, including 3 new migration tests in `backend/tests/test_migrations.py` covering fresh DBs, pre-Alembic legacy DB bridging, and downgrade/re-upgrade round-trip); `cd frontend && npm run build && npm run lint` passed with zero warnings.
  - **Review focus:** Review `docs/tech/engineering-optimizations.md`, start the app against your local database to confirm seamless Alembic stamping/startup, and click through Dashboard, PiggyBank, Reports, Analysis, and Settings to confirm smooth lazy-loaded route transitions.

- [ ] T-032 Transaction Categories filter follows the shared picker behavior
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Transaction Categories filter follows the shared picker behavior — The PiggyBank transaction filter labels Categories above its field. Every category is checked by default when the field reads All; `Select all` checks every option and `Clear` unchecks every option. Clearing categories shows no matching transactions, while the page's `Clear filters` button restores the default all-selected state. The shared picker keeps search, outside-click dismissal, and the existing scrollable option list.
  - **Evidence:** Frontend build and lint passed; `git diff --check` passed. Browser access was unavailable in this session.
  - **Review focus:** Open a PiggyBank with several categories, confirm all boxes start checked, clear and reselect them, then check the Categories label and menu placement beside Sort by, Order, and the date fields on desktop and mobile.

- [ ] T-033 CLI in-process FastAPI fallback and full web feature parity
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] CLI in-process FastAPI fallback and full web feature parity — `cli.py` now uses `httpx` (removing the extra `requests` install) and selects its transport automatically: HTTP when `PIGGYNEST_API_URL` points to a remote API or the local backend is running on `127.0.0.1:8000`, and in-process `TestClient` fallback when no local server is started. Brought CLI to parity with the web app: Register & Account Recovery, Total Net Worth in `display_currency`, category menu + inline creation in Add Transaction, updated types (`expense`, `income`, `transfer_out`, `transfer_in`), View Transactions, Delete Transaction (with PiggyBank transfer pair warning), cross-currency transfer creation & counterpart editing, Category CRUD, Numeric Reports (daily/monthly/yearly, excluding PiggyBank transfers from income/spending), PNG chart export to `data/diagram/` (balance, monthly cashflow, expense breakdown via `matplotlib`), Settings & NTD exchange rates, Excel backup export/import, and Account Deletion. Consolidated CLI tests into `backend/tests/test_cli.py` (removing `test_cli_edit.py`). Updated `README.md`, `docs/specs/architecture-spec.md`, and `docs/specs/data-sync-spec.md`.
  - **Evidence:** Backend test suite passed (69 tests, including 22 CLI tests in `backend/tests/test_cli.py` covering transport fallback, remote safety, auth/register, PiggyBank CRUD & Net Worth, category menu & CRUD, add/list/edit/delete transactions, same/cross-currency transfers, numeric reports, matplotlib PNG chart export, settings/rates, and Excel backup round-trip); verified live on Bob and real in-process FastAPI startup against an isolated temporary SQLite database.
  - **Review focus:** Run `backend/venv/bin/python cli.py` both with and without `uvicorn` running to confirm the displayed mode (`HTTP API` vs `Local in-process API`), try transfers, reports, settings/backup, and inspect generated PNGs under `data/diagram/`.

- [ ] T-034 Side-by-side analytics filters and explicit category selection
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Side-by-side analytics filters and explicit category selection — Combined Graph Analysis places PiggyBanks and Categories controls side by side on desktop and labels each field above its value. The shared filter control gives Reports the same visible labels. Category filters on both analysis views and Reports now start with every available category checked. `All categories` checks all; `Clear` unchecks all and shows a select-category prompt. Changing the selected PiggyBanks resets categories to all of the newly available options. An open filter's glass panel now rises above adjacent panels so the Categories menu stays visible over PiggyBank Analytics.
  - **Evidence:** Frontend build and lint passed; `git diff --check` passed. Visual behavior awaits review.
  - **Review focus:** Open both menus on desktop, check two-column spacing and labels, confirm the single-bank Categories menu overlaps PiggyBank Analytics without being covered, then try All categories, Clear, and individual checkboxes in combined Graph Analysis, single-bank Graph Analysis, and Reports.

- [ ] T-035 Graph Analysis controls and persistent pig menu
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Graph Analysis controls and persistent pig menu — PiggyBank Graph Analysis uses Income and Expenses labels without the obsolete Deposit/Withdrawal wording. Both combined and single-bank Graph Analysis pages have searchable category filters that apply to their charts independently of transaction-list filters. The pie chart's category details control sits below the chart and reads `Category Breakdown`. The fixed pig menu remains available on Dashboard, PiggyBank, Graph Analysis, and Reports, including while add/edit forms are open; the existing desktop gutter continues to reserve space beside content.
  - **Evidence:** Frontend build and lint passed; `git diff --check` passed. Visual behavior awaits review.
  - **Review focus:** Try multiple categories and clear the selection in both analysis views; check the pie details button beneath the chart and FAB placement on forms, analysis, and reports.

- [x] T-036 Numeric chart and report dates, and simpler transaction types
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Numeric chart and report dates, and simpler transaction types — PiggyBank Monthly Summary labels use numeric months (`YYYY/MM` for the year-first setting, `MM/YYYY` for either day-first setting). PiggyBank chart ticks and combined chart axes/tooltips follow the account date format; Reports follows it for daily and monthly periods. Monthly Summary groups by the stored calendar date, independent of browser language and time zone. Deposit and Withdrawal are absent from the new-transaction Type list; existing transactions with those types remain editable under their original type.
  - **Evidence:** Frontend build and lint passed; `git diff --check` passed. Visual behavior awaits review.
  - **Review focus:** Switch through all three Settings date formats and compare the PiggyBank chart, Monthly Summary, combined charts, and Reports. Open an older Deposit or Withdrawal to verify its type remains selected when editing.

- [ ] T-037 Custom calendar and dedicated analytics navigation
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Custom calendar and dedicated analytics navigation — All date fields keep typed entry and now open an app-styled calendar from an icon inside the input. The calendar renders above surrounding panels, chooses its position from available viewport space, and has direct month and year selection. The fixed, larger FAB uses a line-art piggy-bank icon, opens its centered icon links on hover or click, and sits about 10px outside the white content area on desktop without covering transaction actions. Graph Analysis has its own route for the combined Dashboard and individual PiggyBank charts; the PiggyBank ID is passed into the analysis view so its data request runs; Reports stays on its own route. Both pages include a back link to the originating Dashboard or PiggyBank.
  - **Evidence:** Frontend build and lint passed after the FAB and loading fixes. The earlier browser control session was unavailable and the current Python environments lack Playwright, so visual behavior remains for human review.
  - **Review focus:** Check the calendar above and below fields, quick month/year selection, choosing a day, typed dates, FAB hover and its 10px gutter beside the transaction actions, PiggyBank Graph Analysis loading, and each back link on desktop. Mobile layout polish remains deferred in `TODO.md`.

- [ ] T-038 Smooth balance chart lines
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Smooth balance chart lines — PiggyBank and combined Dashboard balance charts use a monotone curve through the same daily or period totals, replacing the previous staircase rendering. Income and expense data and stored transactions are unchanged.
  - **Evidence:** Frontend build and lint passed.
  - **Review focus:** Compare the curve and tooltip values for a PiggyBank with several balance changes, and check the combined chart on Graph Analysis.

- [ ] T-039 Close PiggyBank category filters
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Close PiggyBank category filters — The Categories menu closes when clicking outside or pressing Escape.
  - **Evidence:** An earlier isolated desktop browser check verified both dismissal methods.
  - **Review focus:** Try a long category list and confirm the menu closes without changing selections.

- [ ] T-040 Desktop filter menus and transaction Type width
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Desktop filter menus and transaction Type width — The PiggyBank Categories menu now opens below its field without stretching the filter row. Dashboard and Reports use compact searchable PiggyBank/category menus with fixed-height scrolling lists; bulk actions sit inside the menus as themed buttons. The transaction Type control fills its grid column to reduce the visual gap before Date.
  - **Evidence:** Frontend build/lint passed. An isolated desktop browser check with eight PiggyBanks and 30 categories confirmed Reports filter height stays fixed, the list scrolls and searches, bulk actions work, and Type and Date controls both measure 263px wide. Dashboard filter actions and Reports preselection still worked in a second browser check.
  - **Review focus:** Open the affected filters and transaction form on desktop. Mobile polish is deferred in `TODO.md` at the owner's request.

- [ ] T-041 Fixed-rate currency display
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Fixed-rate currency display — Each user has a display currency and NTD reference rates in Settings. The owner-selected default is `1 SGD = 24.00 NTD` for new accounts; startup fills only missing SGD rates for existing accounts. Rates accept positive values with at most four decimals and show their last update date. Conversion through NTD changes display figures only; missing rates show a Settings prompt.
  - **Evidence:** Backend suite passed (52), including per-user isolation, input validation, account defaults, and an idempotent backfill that preserves custom rates. Bob's local profile showed its new 24.00 rate. Frontend build/lint and conversion tests passed; isolated desktop/mobile browser checks changed 24 to 25 and observed immediate updates in net worth, analytics, and Reports without database writes.
  - **Review focus:** Check Settings rate editing and hover explanations on converted figures; try an unconfigured currency to confirm the rate-needed message.

- [ ] T-042 Combined Total Net Worth card
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Combined Total Net Worth card — The Dashboard sums converted PiggyBank balances into one selected-currency amount, lists up to five currencies with original amounts and shares, and remembers the per-user hide/show setting.
  - **Evidence:** Frontend build/lint passed. Isolated desktop/mobile browser checks compared the total to a two-currency fixture, changed the rate, and confirmed the hidden amount persisted after reload with no horizontal overflow.
  - **Review focus:** Check the card with your real balances, especially the top-currency order and percentage shares.

- [ ] T-043 Combined Dashboard analytics
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Combined Dashboard analytics — Balance, income/spending, money-flow, and category charts combine selected PiggyBanks in the display currency. Bank chips, Select all/Clear all, and a date range apply across chart metrics; PiggyBank transfers affect balance but not income or spending.
  - **Evidence:** Frontend build/lint passed. Isolated 1280px/390px browser checks exercised chip selection, empty state, metric switching, live rate updates, and no horizontal overflow. Ledger calculation tests cover PiggyBank and bank transfers and conversion through NTD.
  - **Review focus:** Compare the ending balance with Total Net Worth when all banks are selected and no date range is active; try chip and date filters on a real ledger.

- [x] T-044 Numeric Reports view
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Numeric Reports view — Dashboard and PiggyBank links open daily, monthly, and yearly income, spending, and net-change summaries with totals, averages, minima/maxima and their periods, and transaction counts. The PiggyBank link preselects that bank. Bank/category/date/currency filters and hidden-amount preference apply; zero-activity periods count in averages.
  - **Evidence:** Frontend build/lint passed. Calendar tests cover empty days, month and year boundaries; ledger tests cover transfers. Isolated desktop/mobile browser checks confirmed figures, preselection, live rate updates, and no horizontal overflow.
  - **Review focus:** Compare a small date range against hand calculations and check how zero periods and transfers appear.

- [ ] T-045 Direct PiggyBank transaction page navigation
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Direct PiggyBank transaction page navigation — Up to five numbered page buttons follow the current page, shifting back at the end, with an ellipsis and last-page shortcut. Previous/Next and a labeled page-number field support direct navigation; invalid or out-of-range entries show an error without moving the page.
  - **Evidence:** Frontend build and lint passed. An isolated browser check with 61 Bob-shaped transactions and ten rows per page exercised numbered links, Enter, empty/non-integer/out-of-range errors, and 1280px/390px widths. The check made no database changes; an earlier API-based check cleaned all 61 temporary Bob transactions and restored the original page size.
  - **Review focus:** Try a long real PiggyBank list and confirm the page links and input feel clear on desktop and mobile.

- [ ] T-046 PiggyNest browser icon and metadata
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] PiggyNest browser icon and metadata — Replaced the Vite favicon with a scalable pig icon in `frontend/public/piggynest.svg`; updated the browser title, description, and theme color in `frontend/index.html`; removed the Vite asset.
  - **Evidence:** Frontend build and lint passed; the production output contains the new icon and no `vite.svg`.
  - **Review focus:** Check the browser tab icon at normal and high-density sizes on desktop and mobile.

- [ ] T-047 Floating Additional Tools button
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Floating Additional Tools button — The Dashboard and PiggyBank view share a fixed pig button that reveals a Graph Analysis action on hover, keyboard focus, or tap. The action toggles the existing charts; Escape returns focus to the pig button.
  - **Evidence:** Frontend build and lint passed. A mobile-sized browser check opened the action by tapping the pig button. The button is removed while an add or edit form is open so it cannot cover form buttons.
  - **Review focus:** Check placement and opening on desktop and mobile, including touch and keyboard access.

- [ ] T-048 Cross-currency PiggyBank transfers with dates
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Cross-currency PiggyBank transfers with dates — Same-currency transfers still use one amount; cross-currency transfers require actual sent and received amounts, with an optional shared date and an implied-rate display. Editing either leg can update its own amount and the counterpart amount independently while keeping direction and shared transaction ID. Excel import validates same-currency equality and cross-currency signs; docs and `AGENTS.md` reflect the new rule.
  - **Evidence:** Backend suite passed (50), including pair creation, editing, account isolation, backup round-trip, bank transfers, and deletion. Frontend build and lint passed. Bob-only desktop/mobile browser checks created an SGD → NTD transfer and edited it on mobile to `-S$12` / `NT$276`, with no horizontal overflow.
  - **Review focus:** Try the transfer form on both screen sizes, confirm the date and implied rate, then edit from either PiggyBank. The browser check also exposed and fixed profile loading for the README Bob account's `.test` email.

- [x] T-049 Compact Type and Category selects
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Compact Type and Category selects — The transaction form gives its Type and Category selects an intrinsic width with a two-rem arrow area, and keeps their labels above the controls on desktop and mobile.
  - **Evidence:** Frontend build and lint passed; Bob-only desktop/mobile form checks found no horizontal overflow and measured compact control widths of 223 and 251 pixels.
  - **Review focus:** Confirm the arrows sit near the selected text and long category labels remain readable.

- [x] T-050 Shared themed dropdowns
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Shared themed dropdowns — Added `ThemedSelect` with an in-app listbox, keyboard arrows, Enter, Escape, Home/End, type-ahead, touch-sized options, and a viewport-aware portal. Replaced every frontend `<select>` in Dashboard, Settings, PiggyBank forms and analytics, and Dashboard charts; option labels are plain text.
  - **Evidence:** Frontend build and lint passed. Bob-only desktop/mobile browser checks exercised keyboard and touch selection, viewport fit, Dashboard currency, and saving/restoring Settings transactions per page; no horizontal overflow was found.
  - **Review focus:** Check long category lists and all dropdown placements on desktop and mobile.

- [ ] T-051 Settings modal from every current page
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Settings modal from every current page — Dashboard and PiggyBank view open the same Profile, Display, Backup, and Danger Zone content in a modal; `/settings` opens it directly over Dashboard. Closing by Escape, backdrop, or close button returns focus to the opener and preserves page scroll. Display changes update the page underneath through the shared user context.
  - **Evidence:** Frontend build and lint passed. Desktop/mobile Bob browser checks covered focus cycling, Escape, direct link, viewport fit, and scroll restoration; changing the date format inside the modal immediately changed the PiggyBank list, then the original format was restored.
  - **Review focus:** Try Settings and each close method on desktop and mobile, including long modal scrolling.

- [ ] T-052 Scalable expense category charts
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Scalable expense category charts — Dashboard and PiggyBank analytics use one shared pie chart with a compact category-count control, scrollable sorted category panel, amounts, and percentages. Slice hover and click show category details. Rounded shares sum to exactly 100.0%.
  - **Evidence:** Frontend build and lint passed. Bob-only tests with 30 temporary categories showed both panels scroll without horizontal overflow; all temporary transactions were removed. The percentage helper summed to 100% for 2, 3, and 30-category fixtures. An isolated 390px layout check confirmed the panel stays inside the viewport.
  - **Review focus:** Inspect the slice tooltip and panel placement on desktop and mobile, including very long category names.

- [ ] T-053 PiggyBank transaction sorting and filtering
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] PiggyBank transaction sorting and filtering — The transaction list sorts by date or signed amount in either direction, filters by multiple categories and an optional typed date range, shows a matching count and empty state, and pages the filtered result. The date range also applies to PiggyBank analytics; PiggyBank transfers stay out of income and expense charts.
  - **Evidence:** Frontend build and lint passed. Four temporary Bob transactions confirmed category and date counts, amount sorting, and no mobile horizontal overflow; the test rows were deleted.
  - **Review focus:** Check the controls with a long ledger, including date-format changes and filtered pagination.

- [ ] T-054 Excel backup controls in Account Settings
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Excel backup controls in Account Settings — Replaced the exposed native file picker with matching Export Excel and Import Excel buttons in `frontend/src/pages/Settings.tsx` and `frontend/src/index.css`.
  - **Evidence:** `npm run build` and `npm run lint` passed; desktop and mobile screenshots showed no overflow, and the Import Excel button opened the file chooser in an isolated browser check.
  - **Review focus:** Confirm the button appearance and placement in Account Settings on desktop and mobile.

- [x] T-055 Inline transaction editor
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Inline transaction editor — Editing a transaction now opens its form directly below that transaction in `frontend/src/pages/PiggyBankView.tsx`, with responsive styles in `frontend/src/index.css`.
  - **Evidence:** Frontend build and lint passed; desktop and mobile checks confirmed the form appears immediately after the selected row, and a PiggyBank transfer remains editable through its paired transaction.
  - **Review focus:** Confirm that editing long transaction lists feels clear on desktop and mobile.

- [ ] T-056 Transaction list keeps its place and formats amounts clearly
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Transaction list keeps its place and formats amounts clearly — Saving or deleting a transaction refreshes the PiggyBank view without the full-page loader, so the scroll position is kept. Amounts show the sign before the currency symbol (`-S$6.42`, `+S$10.00`) through a shared `formatMoney` in `frontend/src/utils/money.ts`, also used for Dashboard balances. Row edit and delete buttons are vertically centered.
  - **Evidence:** `npm run build` and `npm run lint` passed.
  - **Review focus:** Edit a transaction far down a long list and confirm the page stays in place; check amount signs and button alignment on desktop and mobile.

- [ ] T-057 Category consolidation and retired `Transfer` category
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Category consolidation and retired `Transfer` category — `backend/app/domain/category_names.py` maps `Other` and `Transfer` to `Others`, and `Withdraw`/`Withdrawal` to `Withdrawals`, in transaction create/edit, category create/rename, and Excel import. `backend/consolidate_categories.py` (dry run by default, `--apply`) rewrote existing transactions and category lists to match. PiggyBank transfers keep their system `Transfer In`/`Transfer Out` labels.
  - **Evidence:** `pytest tests -q` passed (42); new tests in `backend/tests/test_category_names.py` cover bank transfers, PiggyBank transfers, Excel import of old spellings, and idempotent consolidation. Live data compared against `data/backups/piggynest-before-category-consolidation-*.db`: only categories changed; a second run found nothing.
  - **Review focus:** The fallback is `Others` (the earlier TODO decision said `Other`; changed to match existing data and the owner's request).

- [ ] T-058 Transactions per page setting
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Transactions per page setting — `users.transactions_per_page` (10, 20, 50, or 0 for all; default 20), added by the startup schema upgrade and saved through `PUT /api/v1/auth/me`. Account Settings has a Display section; the PiggyBank transaction list pages client-side with previous/next controls. Charts still use every transaction.
  - **Evidence:** Backend test for per-user values and rejection of other sizes; `npm run build` and `npm run lint` passed. Not yet checked in a browser.
  - **Review focus:** Change the setting, open a long PiggyBank, and check paging on desktop and mobile. The CLI does not read this setting yet.

- [ ] T-059 Per-user date format in the browser and CLI
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Per-user date format in the browser and CLI — `users.date_format` (`YYYY-MM-DD` default, `DD/MM/YYYY`, `MM/DD/YYYY`), saved through `PUT /api/v1/auth/me`; the API still sends and accepts ISO dates. Account Settings > Display has the format choice with a live example (and the label spacing fix). The PiggyBank list shows dates in that format, and the transaction form takes a typed date in it, rejecting mismatches with a message naming the format. `cli.py` reads the format after login and uses it in add/edit prompts and parsing; Add Transaction now also asks for an optional date.
  - **Bug fixed along the way:** The editor used `toISOString()` on API dates, so in UTC+8 it prefilled the previous day and saving moved the transaction back one day. Dates are now handled as calendar dates (`frontend/src/utils/dates.ts`) and sent as `YYYY-MM-DDT00:00:00`.
  - **Evidence:** `pytest tests -q` passed (45), including per-user API tests and CLI prompt/parse/reject tests; parser checked in Asia/Singapore and America/Los_Angeles; `npm run build` and `npm run lint` passed. Not yet checked in a browser.
  - **Review focus:** Switch formats, edit a transaction, and confirm its date stays the same; check the Display section and the form on desktop and mobile.

- [x] T-060 Cleaner PiggyBank balance chart
  - **Context:** Not recorded.
  - **Acceptance:** Not recorded.
  - **Deliverables:**
    - [x] Cleaner PiggyBank balance chart — The analytics line in `frontend/src/pages/PiggyBankView.tsx` plots one point per calendar day (end-of-day balance, or that day's money in/out), on a true time axis with month ticks (`YYYY/MM`, at most ~8), as a step area for the balance with a light gradient fill. Per-point dots are gone; a single dot appears on hover. Tooltip dates use the account date format and amounts use `formatMoney`.
  - **Evidence:** `npm run build` and `npm run lint` passed. Not yet checked in a browser.
  - **Review focus:** Open analytics for a PiggyBank with a month without entries; the gap should now show as a flat stretch, and labels should not overlap on desktop or mobile.
