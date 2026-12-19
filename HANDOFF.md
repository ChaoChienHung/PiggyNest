# Handoff

## Snapshot

- Updated: 2026-12-19. Branch: `main`. Latest work (details in git history and the routed specs):
  1. Recurring rules: own currency (`0008`), day picker plus `requires_confirmation` / `flexible_date` flags (`0009`). Cross-currency, confirm-each-run, and flexible-date runs are staged in the Pending Cart; the owner confirms the charged amount (and date), which is then fixed; `original_amount`/`original_currency` are kept. Covers API, CLI, Excel backup, Ledger Queue, add form, transaction rows. Spec: `docs/specs/pending-notifications-recurring-theme-spec.md`.
  2. Graph Analysis: `All entries` / `Recurring only` / `One-time only` selector, Recurring vs One-time chart, Recurring Schedules report with a charged-currency option.
  3. `backend/attach_recurring_history.py`: links owner-reviewed past entries to a new schedule without changing amounts.
  4. Earlier (2026-12-16): unified Graph Analysis UI, Finance Notes Markdown/KaTeX viewer, multi-plan Budget Planning (`0007`), full Excel backup with plans and notes.

## In-progress work

- 2026-12-19 vault `../PiggyBank/piggynest.db` (now revision `0008`): schedules created with `attach_recurring_history.py`: Claude Pro (UOB, S$30.84, 19th, active), Rental (UOB, S$1,000, 5th, active), Rental (LudwigSingapore, stopped). Transaction count and sum were unchanged (5015 / 6996532 minor units). Pre-change copy is only in a temporary session folder. Vault is **not committed or pushed** (awaiting owner).
- Waiting on owner: Gemini Pro's charge currency/amount, whether Twitch is still subscribed, and whether entry #232 duplicates #2393 (both LudwigSingapore 2025-08-05 -S$900).
- Open question: with `Recurring only`, `Running Balance` / `Ending Balance` add recurring entries on top of the pre-`From` balance; unconfirmed with the owner.

## Verification notes

- 2026-12-19 (day picker + flags): backend `pytest tests -q` -> `113 passed`; frontend lint, build, and all five `node tests/*.mjs` pass. Add form (desktop, 375px), Ledger Queue flexible run, and a form-submitted flexible rule checked against a throwaway DB on separate ports (Bob, `bob@example.com`; the README's `bob@piggynest.test` is rejected by the email validator).
- Not verified: light theme for the new controls.
