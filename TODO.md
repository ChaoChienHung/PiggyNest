# TODO

Unfinished work. Completed work awaiting review is in [REVIEW.md](REVIEW.md). Entries follow the shared project TODO/REVIEW template: Context, optional Scope, Acceptance and Deliverables (Author-driven: Context, Decision needed, Acceptance).

## Task rules

- Write one task per checkbox with a clear outcome and acceptance criteria.
- Give each task the next free `T-001` id, shared with `REVIEW.md` and kept when the task moves there; never reuse one. The last id used is T-061.
- Record scope and dependencies only when they affect implementation.
- Keep long-term ideas here until they are accepted, rejected, or completed. Completed work awaiting human review belongs in [REVIEW.md](REVIEW.md); the current stopping point belongs in the private vault's `HANDOFF.md` when one is mounted, otherwise in [HANDOFF.md](HANDOFF.md).
- Completed engineering backlog upgrades (Alembic migrations, configuration/legacy cleanup, frontend route-based code splitting, and bytecode cleanup) are recorded in [engineering optimizations](docs/tech/engineering-optimizations.md).
- A task may be a broad direction with optional sub-items nested two spaces under it (`  - [ ]`). Put acceptance on the parent when the sub-items are steps toward it, or on each sub-item when they ship separately.
- Check a parent only after every sub-item is checked or removed; `python3 tools/check_docs.py` flags a checked item with an unchecked sub-item.

## Task classification

- `P0..P4` describe importance and impact, not implementation cost; the existing tasks record priority in prose under **Priority**.
- `Agent-friendly`: clear rules and acceptance; can be delegated with little confirmation.
- `Author-driven`: depends on the owner's judgment, taste, naming, direction, or writing intent.
- Quick test: if the core is "build it", it leans Agent-friendly; if the core is "decide what it should be or say", it leans Author-driven. High priority does not imply Author-driven.

## Agent-friendly

- [ ] T-001 Verify email ownership at registration and add shared gateway rate limits before deploying account recovery across multiple API workers.
  - **Context:** Recovery currently proves mailbox control only at reset time, and account-level cooldowns are per process; see [account recovery](docs/specs/account-recovery-spec.md#configuration-and-limits).
  - **Scope:** Registration flow, recovery endpoints, and deployment gateway configuration.
  - **Acceptance:** A newly registered email must be verified before it is treated as an established contact channel, and a multi-worker deployment applies one shared IP-based rate limit to recovery requests.
  - **Deliverables:**
    - [ ] Email verification at registration before the address is treated as an established contact channel
    - [ ] Shared IP-based rate limit for recovery requests in the deployment gateway configuration

- [ ] T-002 Add Financial Planning and Finance Notes menus to `cli.py`.
  - **Context:** `cli.py` tracks browser feature parity over the shared FastAPI routes, but currently stops at Pending Cart, Recurring Schedules, Settings & Backup, and DB inspection.
  - **Scope:** Add CLI flows for Financial Planning (`/api/v1/planning/plans`: list, view items, create/edit/delete, enable/disable) and Finance Notes (`/api/v1/notes`: list/search, view, create/edit multiline Markdown, pin/unpin, delete), plus tests in `backend/tests/test_cli.py` and a short update in `README.md`.
  - **Acceptance:** Users can manage multiple financial plans (including toggling active/disabled) and finance notes end to end from `cli.py`, covered by in-process `pytest` tests in `backend/tests/test_cli.py`.
  - **Deliverables:**
    - [ ] Financial Planning menu in `cli.py`
    - [ ] Finance Notes menu in `cli.py`
    - [ ] Tests in `backend/tests/test_cli.py`
    - [ ] Short update in `README.md`

## Author-driven

- [ ] T-003 Review ambiguous legacy transfers with `backend/repair_transfer_ids.py`.
  - **Context:** Automatic pairing only handles unique matches; unresolved `type=transfer` rows block edit/delete with HTTP 409.
  - **Decision needed:** For each unresolved row, link a confirmed internal pair or classify it as an external bank transfer, following the [transfer repair workflow](docs/workflows/transfer-repair-workflow.md).
  - **Acceptance:** The read-only audit reports no unresolved transaction IDs.

- [ ] T-004 Decide whether to rewrite Git history to purge old SQLite databases and Python bytecode.
  - **Context:** Earlier commits still contain SQLite databases (including the disposable Bob test account) and historical Python bytecode. `.gitignore` now ignores `__pycache__/` and `*.py[cod]`, and tracked `.pyc` files were removed from `HEAD`, but Git history still contains earlier copies.
  - **Decision needed:** Whether a coordinated history rewrite (and force-push) is worth it.
  - **Acceptance:** Either history no longer contains those files, or the decision to keep them is recorded.

- [ ] T-005 Add monthly savings & budget planning with stateful email notifications.
  - **Priority:** Owner wants to design the detailed planning and notification rules before implementation.
  - **Context & Design Direction:**
    - Budget periods run from the first through the last day of each month.
    - Users create a monthly savings & spending plan based on monthly income (auto-sum actual monthly income excluding PiggyBank transfers, or manual expected income), set a savings target, and allocate spending limits across categories with in-app progress bars.
    - Notifications must be **stateful** with a persisted per-period/threshold counter in the database so backend restarts never re-send duplicate emails.
    - Alert thresholds should be user-configurable (e.g., approaching at 70% / 80%, reaching 100%, significantly exceeding 120%+) rather than hardcoded to a single count.
  - **Decision needed:** Finalize the exact planning UX, essential-spending vs discretionary rules, configurable alert threshold structure, and notification cadence/limits.
  - **Acceptance:** Users can configure a monthly savings & spending plan, view live progress bars for remaining spend and overspending, and receive stateful email/app notifications according to their configured thresholds without duplicate sends across restarts.

- [ ] T-006 Scale Financial Planning to support multiple simultaneously active plans with conflict detection.
  - **Context:** Financial Planning currently stores multiple saved plans per user, enforced by `uq_monthly_plans_one_active_per_user` so at most one plan can be active (`is_active = true`) at a time (see [planning spec](docs/specs/planning-spec.md)).
  - **Scope:** Relax the single-active-plan constraint in the schema/API/UI and add cross-plan conflict validation whenever a user enables or edits an active plan (e.g., overlapping linked spending categories across caps, overlapping target PiggyBanks, combined planned share exceeding 100% of income, or incompatible income-base/cycle assumptions).
  - **Decision needed:** Confirm the exact set of conflict rules across plans (including how differing cycles or `actual` vs `manual` income modes interact) and the conflict-resolution UX.
  - **Acceptance:** Users can enable multiple non-conflicting financial plans at the same time; attempting to enable a plan that conflicts with any currently active plan is blocked until resolved, and the UI surfaces a clear notification showing **all** detected conflicts at once with exact locations (which plans, items, categories, PiggyBanks, or share totals conflict).

- [ ] T-007 Add savings rate & month-over-month (MoM) analytics comparison.
  - **Priority:** Owner-led alongside monthly budget & finance planning features.
  - **Scope:** Surface monthly savings rate `(income - spending) / income` and per-category MoM delta percentages (e.g. `Food +18%`, `Transport -12%`) in Reports / Graph Analysis, excluding PiggyBank transfers.
  - **Acceptance:** Users can compare the current period against the prior month across selected PiggyBanks and display currency with clear handling for zero-spend/zero-income baselines.

- [ ] T-008 Add per-PiggyBank savings goals with progress bars.
  - **Priority:** Owner-led alongside monthly budget & finance planning features.
  - **Scope:** Allow setting an optional target amount and target date on a PiggyBank (e.g. `Travel Fund`), displaying a progress bar and required monthly savings pace on the Dashboard card and PiggyBank header.
  - **Acceptance:** Users can set, edit, or clear a PiggyBank's goal; progress updates dynamically with balance changes and integrates cleanly with monthly planning later.

- [ ] T-009 Use PiggyNest from the phone over Tailscale.
  - **Priority:** Recorded at the owner's request on 2026-12-31; not started.
  - **Context:** Mentorion and Noema already do this: `tailscale serve` gives the phone an HTTPS address inside the owner's own tailnet, and the computer must be on. Reference: `docs/specs/phone-access-spec.md` in the Mentorion repo. Here the browser calls `VITE_API_BASE_URL` (default `http://127.0.0.1:8000/api/v1`), which on a phone means the phone itself, so the frontend and the API have to share one address.
  - [ ] Phone access: serve the built frontend and proxy `/api` from one local port, allow only the exact Tailscale host name, and make the app installable. Never use `tailscale funnel` (it is public), and pick an HTTPS port the owner's other apps do not use.
    - **Acceptance:** With the computer on, the owner can sign in, browse, and add a transaction from the phone. The address does not open outside the tailnet, and the desktop workflow is unchanged.
  - [ ] Decide on offline use after trying the first step.
    - **Decision needed:** Suggested scope is adding transactions only: they wait on the phone and are sent once, like Mentorion's queued records. Editing or deleting offline needs the stable IDs and conflict handling in [data synchronization](docs/specs/data-sync-spec.md#offline-sync-alternative). Also decide whether balances may be stored on the phone.
    - **Acceptance:** The decision is recorded; if accepted, sending the same transaction twice never books it twice.
  - **Dependencies:** Comfortable daily use also needs the mobile layout task below.

- [ ] T-010 Polish the mobile layout after the desktop flows are settled.
  - **Priority:** Deferred by the owner. Focus current UI work on desktop.
  - **Scope:** Review Dashboard, PiggyBank transactions and forms, charts, Reports filters, and Settings at common phone widths; keep controls readable and reachable without horizontal overflow.
  - **Acceptance:** The main add, edit, transfer, filter, report, and settings flows work by touch on a narrow screen, with no clipped content or controls covering one another.

- [ ] T-011 Add a finance-planning chatbot.
  - **Priority:** Deferred by the owner until the basic features are settled.
  - **Decision needed:** Choose an AI provider, data-sharing boundary, and whether advice can use individual transactions.
  - **Acceptance:** Users can ask about spending and savings plans from the app; private ledger data is sent only under the agreed policy.

## Discussion

- Consider route-level service extraction when transaction workflows grow, and centralize shared authentication and ownership queries.
- Decide whether bank transfers need a dedicated counterparty field. Cross-currency PiggyBank transfers already store the actual sent and received amounts entered by the user; daily web rates are used only for display and estimates.
- If offline multi-device editing becomes a requirement, follow the stable-ID and conflict design in [data synchronization](docs/specs/data-sync-spec.md#offline-sync-alternative); Excel backup is currently add-only.
