# Architecture

## Running application

The browser runs a React single-page application. `frontend/src/api/` wraps HTTP requests to the versioned FastAPI routes in `backend/app/api/v1/`. Authentication uses a bearer token. Each query for banks, transactions, categories, backup data, or statistics is scoped to the authenticated user.

The API uses SQLAlchemy sessions against SQLite by default. `backend/app/models/` defines the persisted schema, `backend/app/schemas/` defines request and response shapes, and `backend/app/domain/` holds reusable rules. Some endpoint modules still perform database orchestration directly; move a workflow into a service when it has multiple callers or needs more complex invariants. `backend/app/db/repositories/` currently covers only some resources. Avoid adding repository wrappers that merely repeat a one-line query.

`backend/app/domain/transactions.py` and `backend/app/domain/reports.py` are older CSV/pandas bookkeeping code; the FastAPI app does not route through them. `cli.py` is a root CLI client that calls the FastAPI API over HTTP (when a remote `PIGGYNEST_API_URL` is configured or a local server is already running) or runs the local FastAPI app in-process when no local server is started. Keep the legacy CSV modules distinct until there is a deliberate migration or removal.

## Transaction identity and transfers

Every transaction has a numeric `transactions.id`. A standalone transaction's logical `transaction_id` is `entry:<id>`. A **PiggyBank transfer** between two owned PiggyBanks creates **two** transactions in one database commit: a negative source transaction and a positive target transaction. Both have `type=transfer` and the same UUID in `transfer_group_id`, exposed as `transaction_id`. The transfer API also returns both numeric transaction IDs.

A **bank transfer** has one transaction because the other account is outside PiggyNest. `type=transfer_out` uses a negative amount; `type=transfer_in` uses a positive amount. Its `transfer_group_id` is null, and it is created, edited, or deleted by its numeric transaction ID. Bank transfers out count as spending and bank transfers in count as income, unless their category is [left out of totals](#categories-left-out-of-totals); users can choose a category to describe their purpose.

Create a PiggyBank transfer only through `POST /api/v1/transfers`. The ordinary transaction endpoint rejects `type=transfer` while accepting `transfer_out` and `transfer_in`. A same-currency transfer has one positive `amount` and creates equal debit and credit amounts. A cross-currency transfer also requires a positive `received_amount` in the target currency; these are the actual amounts from the bank record, not amounts calculated from a fetched rate. The optional `date` is applied to both sides; without it, both sides use the current time. The frontend shows the implied rate as a check.

Fetch or edit any owned transaction with `GET` or `PUT /api/v1/transactions/{id}`. `GET /api/v1/transfers/{transaction_id}` returns both owned transfer legs for editing. For a same-currency PiggyBank transfer, editing one signed amount mirrors it to the other leg. For a cross-currency transfer, `amount` edits the selected leg and optional positive `counterpart_amount` edits the other leg, preserving each direction. Editing the note or date updates both legs in one commit. Transfer direction and directional categories are fixed. Delete either transaction through `DELETE /api/v1/transactions/{id}` and the backend deletes both in the same commit. Deleting either PiggyBank also removes both transactions.

Categories describe purpose, not money movement. `Transfer` is not a user category: bank transfers fall back to `Others`, and PiggyBank transfers carry system `Transfer In`/`Transfer Out` labels. `app/domain/category_names.py` maps old spellings (`Other`, `Transfer`, `Withdraw`, `Withdrawal`) to `Others` or `Withdrawals` wherever a category is written, including Excel import.

### Categories left out of totals

`categories.counts_in_totals` (`0018_category_counts_in_totals`, on by default) is the user's choice, made under Settings → Categories or in the CLI's category menu. No category name is treated specially. Turning it off suits money that only passes through, such as loans or money held for someone.

- **Left out of:** income, spending, category charts, recurring totals, and a plan's income and caps, for past and future entries alike. Turning it on again restores them.
- **Still included in:** balances, net worth, net change, and a plan's PiggyBank targets, because the money really moved.
- **One rule:** `Transaction.counts_in_totals` works it out from the owner's category with the same name (ignoring case) and every transaction response carries it, so the browser (`isMoneyFlow`), CLI, and `/statistics` cannot disagree. An entry without a category, or whose category was deleted, counts.

### Renaming and deleting categories

Transactions, pending items, recurring schedules, and plans store a category's name, so `app/domain/category_changes.py` changes them together, ignoring case and only for the owner. Amounts, dates, and balances never change, and PiggyBank transfers keep their system labels.

- **Rename** (`PUT /api/v1/categories/{id}` with `new_name`) reaches everything that uses the category and keeps its income-and-spending choice. Two categories may not differ only by case.
- **Delete** (`DELETE /api/v1/categories/{id}`) removes an unused category at once. One in use returns HTTP 409 until the caller passes `move_to=<category id>` or `clear=true` (no category); `GET /api/v1/categories/{id}/usage` counts what uses it. Moved entries then count as their new category does.
- **Plans:** a category belongs to one cap, so when the new category already has a cap, that cap keeps it. Clearing puts `Uncategorized` in the plan, so it keeps following the same entries.

Older `type=transfer` transactions may lack `transfer_group_id`; some are historical PiggyBank transfers and others may represent bank transfers. `domain/transfer_links.py` identifies PiggyBank pairs only when amount, timestamp, source and target PiggyBank names, categories, and description agree uniquely. The [repair program](../workflows/transfer-repair-workflow.md) audits them and can persist shared IDs. For an unresolved transaction, a person can explicitly link a reviewed debit and credit or mark it as a bank transfer. Until classified, editing or deleting that transaction, or deleting its PiggyBank, returns HTTP 409. Excel import rejects unclassified `type=transfer` transactions; run the repair before exporting data that will be imported elsewhere.

Balances sum signed integer minor units within a PiggyBank, then convert to the currency's major unit for the API. The current supported currencies (NTD and SGD) both have two decimal places. API and Excel import reject sub-cent values. A new entry can be sized as a [percentage of the balance](#percentage-of-the-balance) instead of an amount. Global income and spending statistics also accumulate integer minor units and exclude PiggyBank transfers, since moving funds between owned PiggyBanks does not change overall income or expense.

### Percentage of the balance

New transactions, pending items, recurring schedules, and PiggyBank transfers take either `amount` or `balance_percent`, never both (HTTP 422). The percentage is signed like an amount, above 0 and at most 100, with up to six decimals because monthly interest can be a few thousandths of a percent. `backend/app/domain/balance_share.py` holds the calculation; `frontend/src/utils/balanceShare.ts` repeats it only for the form's preview.

- **Which balance:** the settled balance of the entry's own PiggyBank (the source of a transfer), counting every entry dated on or before the entry's date. For today that is the current balance; an entry dated in the past uses the balance of that day. A pending item without an expected date uses today. Pending items never count.
- **Result:** in the PiggyBank's currency, rounded to the cent with half a cent away from zero. The percentage's sign gives the direction.
- **Zero or negative balance:** the share is 0, so an overdraft never reverses the direction. A share of 0.00 records nothing: the API answers HTTP 400, and a recurring run is [skipped](pending-notifications-recurring-theme-spec.md#percentage-of-the-balance-0016_recurring_balance_percent).
- **Stored value:** transactions, transfers, and pending items store only the resulting amount, which later balance changes never rewrite. Only a recurring schedule keeps the percentage. A cross-currency transfer still needs its `received_amount`. Editing an existing entry takes an amount.

Each user has a display currency. Rates are quoted as NTD per one unit of another currency, and `domain/fx.py` picks one per currency for both the API and recurring estimates: the user's own rate (`manual`), then the shared daily web rate (`web`), then the seeded `1 SGD = 24.00 NTD` (`default`, `currency_rates.is_default`), which only covers the time before a web rate arrives.

- **Endpoints:** `GET /api/v1/auth/me/rates` returns the rates in effect with `source`, `updated_at` (the quote date for web rates), and `web_rate_to_ntd` for comparison. `PUT .../{currency}` saves the user's own rate (at most four decimal places), which a web refresh never overwrites. `DELETE .../{currency}` returns to the web rate, or HTTP 409 if there is none. All three affect only the authenticated user.
- **Refresh:** `domain/market_rates.py` reads [Frankfurter](https://frankfurter.dev) (no key) on the first `GET` of each UTC day and stores the quotes in `market_rates` (`0010_market_rates`). It requests every currency against TWD, so no user data or list of held currencies is sent. If the request fails, the last saved quotes stay in use with their date, and the next attempt waits 10 minutes. `MARKET_RATES_ENABLED=false` turns it off; tests do this.

Browser conversion goes through NTD when neither source nor display currency is NTD. A missing rate must be shown to the user instead of silently treating currencies as equal. Rates never rewrite stored amounts: every transaction is stored in its own PiggyBank's currency, and a cross-currency recurring charge is posted only after the owner confirms the PiggyBank-currency amount ([cross-currency schedules](pending-notifications-recurring-theme-spec.md#cross-currency-schedules-via-the-pending-cart-0008_cross_currency_recurring)). The Dashboard and Reports fetch the signed transactions of selected PiggyBanks, convert each amount for display, and aggregate them by calendar period; PiggyBank transfer rows affect the balance but not income or spending. The older `/statistics` endpoint still returns native-currency aggregates and is not used for the combined Dashboard charts.

## Persistence and backup

The default database URL points to the repository's Git-ignored `data/piggynest.db`, independent of the API process's working directory. The API creates it on first startup. A fresh clone needs a newly registered test account. Automated tests override the URL and use an isolated SQLite database.

Excel export has `Piggy Banks`, `Transactions`, `Categories`, `Goals`, `Goal Changes`, `Financial Plans`, `Plan Items`, and `Finance Notes` sheets (remaining backwards-compatible with legacy 3-sheet workbooks on import). Import validates all rows, remaps PiggyBank/transfer/plan IDs, then commits the account import atomically. Its `entry_id` records a row's original ID; `transaction_id` links the two sides of a transfer; optional `original_amount` / `original_currency` keep a cross-currency entry's foreign charge (both or neither, same sign as `amount`, a currency other than the PiggyBank's, never on a PiggyBank transfer). Workbooks from before these two columns still import. Same-currency pairs must sum to zero; cross-currency pairs require one debit and one credit in banks with different currencies. An imported account receives fresh database IDs.

In older CSV files, `Transaction ID` can restart for each PiggyBank and year, so it identifies a source row only together with its PiggyBank and file. The source `Balance` is a per-file running total; PiggyNest calculates balances from signed imported amounts. The legacy importer keeps possible PiggyBank transfers in a local review report until their relationship is confirmed.

`app.main` runs versioned Alembic schema migrations via `run_migrations(engine)` (`backend/migrations/`), automatically bridging pre-Alembic SQLite databases (including `transfer_group_id`, `token_version`, integer minor-unit amounts, planning/notes tables, and `is_active`) while keeping `data/piggynest.db` and `../PiggyBank/piggynest.db` cleanly evolved across revisions.
