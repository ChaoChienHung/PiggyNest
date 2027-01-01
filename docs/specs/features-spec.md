# Feature guide

Use the [Repository Map](../../README.md#repository-map) for each folder's overall purpose. This page shows where a feature is implemented; [architecture](architecture-spec.md) holds the detailed contracts and [design decisions](../design/design-decisions.md) explains why they exist.

## Accounts and sign-in

The first visit to a PiggyNest without accounts opens the setup page, where the password is typed twice, and then opens the Dashboard. After that, a new browser or phone asks only for the password (`POST /api/v1/auth/unlock`) when there is one account, or when `UNLOCK_EMAIL` in `backend/.env` names which of several to unlock; otherwise it asks for email and password. Five wrong unlock passwords within a minute pause unlocking, while signing in with email still works. Once unlocked, the browser remembers the last account (email and username, never the password) and the unlock page asks only for the password. **Use another account** forgets it and shows the full sign-in page; deleting the account forgets it too. **Lock** on the Dashboard ends the session in that browser and keeps the account remembered. `GET /api/v1/auth/setup` only says whether any account exists and whether one can be unlocked, never whose it is. The API authenticates requests and scopes PiggyBanks, categories, transactions, and backups to the signed-in user.

The sign-in page also offers username reminders and email-code password resets. See [account recovery](account-recovery-spec.md) for the flow, mail configuration, and security limits.

Look in [`frontend/`](../../frontend/) for the screens and API calls, and [`backend/`](../../backend/) for authentication, authorization, and tests.

## PiggyBanks and transactions

Each PiggyBank has one currency and a balance calculated from its signed transactions. Users can create, view, edit, and delete a transaction by its numeric ID. The unit beside a new entry's amount can be `% of balance` ([rules](architecture-spec.md#percentage-of-the-balance)). The root `cli.py` offers the same ID-based edit through the API.

Look in [`frontend/`](../../frontend/) for the ledger and edit form, and [`backend/`](../../backend/) for the transaction routes, data model, and tests. See [transaction identity](architecture-spec.md#transaction-identity-and-transfers) for the shared logical ID used by PiggyBank transfers.

## Transfers

A PiggyBank transfer moves money between two owned PiggyBanks and keeps its two transactions linked. A bank transfer moves money to or from an account outside PiggyNest and has one transaction. The [terminology](../../README.md#terminology) and [transaction contract](architecture-spec.md#transaction-identity-and-transfers) define both cases. Historical records that need classification use the [transfer repair guide](../workflows/transfer-repair-workflow.md).

Look in [`frontend/`](../../frontend/) for the transfer form and ledger actions, and [`backend/`](../../backend/) for pair creation, atomic edits and deletion, repair, and tests.

## Backups and legacy imports

Users can export and import an Excel backup from the browser. See [persistence and backup](architecture-spec.md#persistence-and-backup), and [transfer repair](../workflows/transfer-repair-workflow.md).

Excel import assigns new local numeric IDs. It does not merge two independently edited copies of the same PiggyBank. See [backup identity and future synchronization](data-sync-spec.md).

Look in [`frontend/`](../../frontend/) for backup controls, [`backend/`](../../backend/) for validation and import logic, and `data/` for the local database and review reports. The `data/` directory is ignored by Git.

**Add Transaction** in the menu adds a one-time, recurring, or pending entry, or a PiggyBank transfer, to a PiggyBank chosen in the dialog, which starts on the one used last in that browser. A recurring entry also starts its schedule. Percentage amounts are entered on the PiggyBank's own page.

Settings → Categories renames and deletes categories everywhere they are used ([rules](architecture-spec.md#renaming-and-deleting-categories)).

## Statistics and reports

The browser combines selected PiggyBanks in the account's display currency using NTD reference rates: updated daily from the web, or the user's own rate where one is saved in Settings ([rules](architecture-spec.md)). The Dashboard shows one net worth total and combined balance, income, spending, and category charts. Graph Analysis filters by PiggyBank, category, and date; a single PiggyBank analysis filters by category and date. A third heading selector (`All entries` / `Recurring only` / `One-time only`) limits every chart, total, and period drill-down to transactions posted by a recurring schedule (`recurring_rule_id` set) or to the rest; like the category filter, it applies inside the date range while the balance before `From` still counts every entry. With `All entries`, a stacked **Recurring vs One-time** bar chart splits each period's income and spending and states the recurring share; unless `One-time only` is chosen, a **Recurring Schedules** report lists each schedule's posts, signed total, and last post date in the range (`summarizeRecurringRules` in `frontend/src/utils/ledgerAnalytics.ts`, tested in `frontend/tests/ledgerAnalytics.test.mjs`). Archiving a stopped schedule preserves its recurring totals. Deleting a schedule clears the link, so its past transactions count as one-time. When a schedule was charged in another currency, the report's currency menu switches its totals between the analysis currency and the charged currency. Holding and dragging across a Graph Analysis chart zooms into that stretch (`ZoomableChart.tsx`, rules in `chartZoom.ts`): it fills in From and To, so every total and chart follows, and three periods or fewer switch to the next finer scale. Zoom out goes back one zoom at a time; editing a date forgets them. On touch the hold comes first, so a swipe still scrolls. Category filters on Graph Analysis and Reports show every category selected by default; All categories selects every checkbox and Clear selects none. The Reports view shows numeric summaries by day, month, and year; empty calendar periods count in averages. Chart and report dates follow the user's Settings date format; monthly labels use numeric `YYYY/MM` or `MM/YYYY`. PiggyBank transfers are excluded from income and spending totals; bank transfers follow their signed direction. Categories the user unchecks under Settings → Categories are left out of both totals but stay in balances ([rules](architecture-spec.md#categories-left-out-of-totals)). Conversion changes display values only, never stored ledger amounts.

Look in [`frontend/`](../../frontend/) for charts and report views, and [`backend/`](../../backend/) for calculations and tests.

## Coming Up

The Dashboard lists what needs attention soon: dated Pending entries that are overdue, and Pending entries and active schedules dated within the next 7 days, earliest first. It shows five and links to Ledger Queue for the rest, and disappears when there is nothing. Pending entries without a date are left out. Ledger Queue marks overdue entries too. The rules are in `frontend/src/utils/upcoming.ts`, tested in `frontend/tests/upcoming.test.mjs`.

## Side menu

Above 640px a menu on the left (`AppNav.tsx`) reaches every page, Finance Notes, Notifications, Settings, the theme, and Lock. The pig at the top is Add Transaction. Below 1024px the menu shrinks to icons. Graph Analysis and Reports opened from a PiggyBank's page start with that PiggyBank.

## Phone layout

One responsive app serves every screen; at 640px and narrower it changes layout, and features stay in one codebase. `usePhoneLayout.ts` and the phone block at the end of `index.css` must use the same width.

- **Bottom bar** (`AppNav.tsx`): Home, Queue with the pending count, Add, Planning, and More. It replaces the side menu; Notifications stays in the header of the Dashboard and of each PiggyBank. The bar hides while typing.
- **More** (`/more`, `pages/More.tsx`) is a page, so the phone's back gesture works: cards for Graph Analysis, Reports, and Finance Notes, then Settings, the theme, and Lock. Wider screens redirect it to the Dashboard.
- **Add**, here and in the side menu, uses the open page's own form on the Dashboard and a PiggyBank's page (`ledgerEvents.ts`); elsewhere it opens the Add Transaction dialog and reloads the page after saving.
- **Lists:** PiggyBanks are rows, with pinning and deleting behind Edit. Entries take two lines without their ID, which search still finds.
- **Filters** are closed until opened, and the button counts those in use.

## Pending cart, notifications, recurring schedules, and dark mode

- **Pending Cart:** Users can stage delayed payments (such as credit-card authorizations with undecided settlement dates) without affecting PiggyBank balances, then confirm them with a final date and amount to post atomically to the ledger.
- **In-App Notifications:** Pending actions and recurring postings deliver idempotent in-app notifications accessible from the bell; clicking any notification opens a formatted popup letter.
- **Recurring Schedules:** Users can attach daily, weekly, monthly, or yearly schedules (with custom intervals and optional end dates) when adding transactions or in Ledger Queue > Recurring. There each schedule can be edited at any time: amount, timing, whether it posts automatically or waits in Pending, and which PiggyBanks pay it, including fixed amounts split between several. A schedule can also be a percentage of its PiggyBank's balance, worked out at each run. Users can pause or stop future runs without deleting historical transactions, archive a stopped schedule, and restore it without restarting it.
- **Dark Mode:** Users can toggle between Light (Soft Pastel) and Dark (Soft Dark-Plum) themes from the menu, Login screen, or Settings → Display, persisted across reloads without flash.

See [pending, notifications, recurring, and dark mode](pending-notifications-recurring-theme-spec.md) for the technical architecture, database contracts, and idempotency guarantees.

## Financial planning and finance notes

- **Financial Planning** (`/planning`, always available; reachable from the menu and Finance Notes): users can save multiple financial plans, keep at most one plan active (`is_active`) at a time, or disable all plans without deleting them; each plan counts cycles from its start date. Each item has its own cycle (daily, weekly, monthly, yearly) and is sized as a percentage of income or a fixed amount. A cap limits spending in linked categories and rolls its balance into the next cycle, up to an optional limit; a target counts how much the balance of its chosen PiggyBanks grows and carries a shortfall or surplus into the next cycle. Plans can be duplicated, and enabling an older plan asks whether to start counting afresh. A report compares each item's current cycle with what carried over, and a pie chart shows the planned shares in any period. Plans are created and edited in a dialog over the page, which asks before discarding unsaved changes. The legacy `users.monthly_planning_enabled` column is kept (alongside `users.finance_notes_enabled`) but no longer exposed or read.
- **Goals**: money kept for one purpose, with an amount to reach, across all PiggyBanks and without adding transactions. Managed in the Goals section of Financial Planning; the Dashboard shows only how much is **Reserved** for goals and **Unassigned**, not the amounts to reach. In a plan, a goal is its own item, separate from PiggyBank targets; enabling the plan creates or links the goal, and each cycle the user confirms what was added. A plan can also choose which categories count as income. See [planning-spec.md](planning-spec.md#goals).
- **Finance Notes** (always available): the menu and Financial Planning open them in a dialog over the current page, with the list beside the open note; on phones it fills the screen and shows one at a time. The dialog's expand button opens the full page (`/notes`). Both views share one state (`frontend/src/context/NotesProvider.tsx`), so unsaved drafts survive closing the dialog, changing pages, and switching notes; they are kept in memory only, so reloading warns first and signing out clears them. Notes are searchable, can be pinned, and are written in Markdown with optional LaTeX math. A note opens as rendered Markdown (headings, lists, task lists, scrollable flexible tables with column alignment, quotes, code, links, and KaTeX `$...$`/`$$...$$` formulas) and switches to a plain-text editor with **Edit**; Save or Cancel returns to the view. Rendering is done by a small built-in parser (`frontend/src/utils/markdown.ts`, tested in `frontend/tests/markdown.test.mjs`) that never injects raw HTML from note text, renders math safely via KaTeX (`trust: false`, keeping currency `$` such as `$50` as plain text), and only links `http(s):`/`mailto:` URLs. The legacy `users.finance_notes_enabled` column is kept but no longer exposed or read.

See [financial planning](planning-spec.md) for the cycle, conversion, and rollover rules.
