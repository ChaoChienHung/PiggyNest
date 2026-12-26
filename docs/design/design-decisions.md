# Design decisions and rationale

This page consolidates the former root and backend `DevNotes.md` files. It distinguishes implemented choices from older proposals.

## Database-centered application

The project began with a database-first approach because banks, transactions, and account ownership are central to its behavior. SQLAlchemy models describe storage, Pydantic schemas describe the API contract, and domain modules hold rules that can be reused without HTTP. A separate service layer was proposed for workflows spanning several repositories; the running API currently implements several of those workflows in route modules. Extract services when the same operation or invariant is duplicated, especially for transfer creation, deletion, and future editing.

The API is organized by resource under `app/api/v1/`, with route composition in `app/main.py`. This keeps related endpoints discoverable. An earlier proposal compared one large router (less boilerplate, harder to navigate), resource routers (clearer ownership, some repeated setup), and a hybrid with a version-level aggregator. The current structure uses resource routers; a dedicated aggregator is an optional later cleanup.

## Single database file partitioned by tables

PiggyNest keeps **one SQLite file (`piggynest.db`) partitioned logically by domain tables** (accounts and recovery, PiggyBanks and transactions, categories and rates, pending/notifications/recurring schedules, budget plans and items, and finance notes) instead of splitting into separate `.db` files such as `piggybank.db`, `note.db`, and `plan.db`. In SQLite, separating modules into dedicated tables within one database is the cleaner boundary for four reasons:

1. **Cross-table referential integrity and cascades:** SQLite cannot enforce `FOREIGN KEY` constraints or `ON DELETE CASCADE` across separate database files. Both `finance_notes` and `monthly_plans` belong to `users`, and `plan_allocations` reference `piggy_banks` (target PiggyBank IDs) and `categories` (cap category names). Splitting `plan.db` from `piggybank.db` would leave those links unchecked and vulnerable to ID mismatch across mismatched restores.
2. **Cross-module ACID atomicity:** Operations spanning multiple modules—such as deleting an account or importing a full Excel backup (which creates new PiggyBanks and remaps their fresh IDs into imported budget targets)—must succeed or roll back as one transaction. Separate SQLite files cannot guarantee atomic multi-file commits.
3. **Unified migrations and vault snapshots:** A single database file uses one `DATABASE_URL`, one linear Alembic revision history (`backend/migrations/`), and one atomic binary snapshot inside the optional `../PiggyBank` private Git vault, avoiding multi-file version skew or three-way test harness setup.
4. **When splitting would actually add value:** Multiple binary `.db` files still offer neither human readability nor line-level Git diffs. Only storing freeform notes as plain `.md` files (e.g. `notes/*.md`) would provide external-editor and diff benefits, at the cost of file-naming and delete/sync bookkeeping; keeping all structured state in one SQLite file while supporting full `.xlsx` backup export/import keeps the system simple and portable.

See [technology stack](../tech/tech-stack.md#storage-layout) for the physical table grouping and [persistence and backup](../specs/architecture-spec.md#persistence-and-backup) for the backup contract.

## Transfer integrity

Two signed transactions preserve each PiggyBank's ledger while a shared UUID identifies one PiggyBank transfer. The two transactions are committed, edited, or deleted together. A bank transfer is a separate, single signed transaction with its own ID because the other account is outside the application. This distinction keeps payments to other people from being mistaken for broken PiggyBank transfers. Cross-currency PiggyBank transfers record the actual sent and received amounts separately; display exchange rates never alter either ledger amount. Global spending excludes PiggyBank transfers. Legacy data is paired only when evidence is unique; ambiguous transactions require a person to mark a bank transfer or confirm a pair.

Monetary values use signed integer minor units in SQLite. This makes balances, paired transfer checks, and statistics exact at cent precision. The public API still uses ordinary major-unit numbers for compatibility. Inputs with more than two decimal places are rejected rather than silently rounded; the one-time old-database migration rounds existing Float values to cents. For the Ludwig CSV import, known sub-cent Float residue around whole NTD values is normalized explicitly before writing. A transfer with a source-side fee is represented as an equal-principal transfer pair plus a separate fee expense, preserving the original source-bank total.

## Recurring schedules as editable plans

Decided by the owner on 2026-12-26. A schedule used to belong to one PiggyBank, so moving a bill such as rent to another account meant a second schedule and a split history. A schedule is now its own thing, edited like a goal, and names the PiggyBanks that pay it, optionally split by fixed amounts. It stays outside financial plans so that switching plans never stops a bill. It was first placed in Financial Planning; the owner moved it the same day to the Ledger Queue page beside Pending, because plans and goals never touch the ledger while a schedule posts to it or feeds Pending. The page replaced the Ledger Queue dialog, which was too small to edit in. See [accounts](../specs/pending-notifications-recurring-theme-spec.md#accounts-0015_recurring_accounts).

## Foreign-currency recurring charges

Decided by the owner on 2026-12-19. Each transaction is stored only in its PiggyBank's currency, so a later rate edit never changes a past entry; that was the owner's requirement, and no per-transaction rate snapshot was added. Combined views still convert with the current saved rate, which is the right basis for today's net worth. For a recurring charge in another currency (e.g. NTD subscriptions paid from an SGD PiggyBank), the bank decides the final amount, so each run is staged in the existing Pending Cart with an estimate and the owner enters the charged amount, as with a cross-currency PiggyBank transfer. The original foreign amount is kept beside the confirmed amount, so the implied rate needs no separate column. The owner also chose (same day) to pick each schedule's day explicitly (1–28 monthly, a weekday, or a month and day) and to make "confirm each run" and "charge date varies" separate options, so subscriptions billed on a different day each month are staged first and posted with their real date. On 2026-12-26 the owner replaced the picked day for these with the first day of each period, so they wait in Pending all period. See [cross-currency schedules](../specs/pending-notifications-recurring-theme-spec.md#cross-currency-schedules-via-the-pending-cart-0008_cross_currency_recurring).

## Multiple locations and account recovery

Two independent SQLite databases can assign the same numeric transaction ID to different records. The Excel importer remaps these IDs safely but cannot merge separate edits to the same PiggyBank. The chosen multi-location path is one shared backend with one persistent database, configured through the frontend and CLI API URLs. This avoids introducing a conflict algorithm into the backup format. Offline synchronization remains a separate proposal in [data synchronization](../specs/data-sync-spec.md).

Email is the login identifier, while username is a display name. A reminder email helps users recover the latter; an eight-digit, short-lived code authorizes a password reset for a mailbox holder. The code is stored as a keyed digest, limited by time and attempts, and never returned by the API. Resetting the password increments the token version so old bearer tokens stop working. The flow and its remaining deployment requirements are in [account recovery](../specs/account-recovery-spec.md).

## Visual design

The May 2026 visual refresh chose a pink and gold palette (`#ff8da1`, `#ffd166`) with cream backgrounds. `frontend/src/index.css` contains theme tokens, a drifting radial background, focus and button transitions, and lifted bank cards. The login and registration pages use a responsive split-screen layout, with an inline SVG pig and CSS-animated coins. Inline SVG avoids separate bitmap assets and stays sharp at different display sizes, at the cost of more JSX and CSS to maintain.

The pages use `.page-layout-container` and `.back-to-dashboard-link` for more spacious alignment. The pig-and-coin floating action menu uses a transparent `::before` pointer bridge so the hover menu stays reachable. The single-bank view includes a running-balance line chart, monthly cash-flow bar chart, and expense-category pie chart. Recharts renders interactive SVG elements; it handles chart layout and events, while CSS supplies the application theme. SVG sharpness is a useful reason for these charts, but smoothness depends on browser and chart size rather than being guaranteed by the format.

## Planned category vocabulary

Category consolidation is tracked in [TODO.md](../../TODO.md); these names are decisions, not yet a data migration. Use `Withdrawals` for the category because it names a group of transactions, while `Withdraw` is a verb. The transaction type remains `withdrawal`. Use `Other` as the singular fallback category label. Functional subscriptions such as Claude and Gemini Pro belong in `Software & Digital Services`; `Entertainment` describes leisure purchases, and subscription billing belongs in the transaction description rather than determining the category by itself.

## Earlier proposals and current status

The old notes proposed FastAPI, login, piggy banks, currencies, aggregate costs, and replacing CSV storage; the running app implements these through the React/FastAPI/SQLite path. They also proposed storing only monthly summaries. Monthly summaries alone would discard the transaction detail needed for edits, audit, and backup, so any future materialized summary should be derived from the ledger. Streamlit was suggested as a test UI but is not part of the current application. See [TODO.md](../../TODO.md) for actionable remaining work.
