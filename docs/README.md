# Docs

This page maps `docs/` by purpose and routes each feature to its starting documents. Terminology, folder responsibilities, and what each root file owns live in the root [README.md](../README.md) (`Terminology`, `Repository Map`, and `Documentation ownership`). This page is not a file-by-file index.

## Find by task

- Before editing project docs: follow the documentation rules in [AGENTS.md](../AGENTS.md#boundaries) and read the surrounding context of affected docs.
- After a change that affects behavior, interfaces, data, workflows, or docs: update the documents routed below for that feature, then `HANDOFF.md`, `TODO.md`, or `REVIEW.md` as described in [Documentation ownership](../README.md#documentation-ownership).
- Before changing a feature or subsystem: read its contract via the feature navigation below.
- For repo procedures, check `workflows/`.

## Feature navigation

| Feature / scope | Main folders | Start reading |
| --- | --- | --- |
| Feature overview and where each workflow is implemented | `backend/`, `frontend/` | [specs/features-spec.md](specs/features-spec.md) |
| System architecture, transactions, PiggyBank vs. bank transfers, currencies, persistence | `backend/app/`, `frontend/src/api/` | [specs/architecture-spec.md](specs/architecture-spec.md), [design/design-decisions.md](design/design-decisions.md) |
| Historical transfer repair (`entry:<id>` classification) | `backend/` (`repair_transfer_ids.py`) | [workflows/transfer-repair-workflow.md](workflows/transfer-repair-workflow.md) |
| Phone access over Tailscale, installable app | `frontend/` (`vite.config.ts`) | [workflows/phone-access-workflow.md](workflows/phone-access-workflow.md) |
| Excel backup, multi-location shared backend, future offline sync | `backend/`, `frontend/`, `cli.py` | [specs/data-sync-spec.md](specs/data-sync-spec.md) |
| Account recovery (email reset codes, attempt limits, token invalidation) | `backend/`, `frontend/` | [specs/account-recovery-spec.md](specs/account-recovery-spec.md) |
| Pending cart, notifications, recurring schedules (accounts, editing, merging), dark mode | `backend/app/`, `frontend/src/` | [specs/pending-notifications-recurring-theme-spec.md](specs/pending-notifications-recurring-theme-spec.md) |
| Financial planning (cycles from a start date, caps, rollover, planned-share pie) | `backend/app/`, `frontend/src/` | [specs/planning-spec.md](specs/planning-spec.md) |
| Technology stack, configuration, engineering upgrades and measured results | `backend/`, `frontend/` | [tech/tech-stack.md](tech/tech-stack.md), [tech/engineering-optimizations.md](tech/engineering-optimizations.md) |
| Agent handoff, task tracking, and automation guardrails | repo root, `docs/agents/` | Root file responsibilities in [README.md](../README.md#documentation-ownership); [agents/guardrails.md](agents/guardrails.md), [agents/provenance.md](agents/provenance.md), [agents/evals.md](agents/evals.md), [agents/workflows.md](agents/workflows.md) |

## Classification & placement rules

`docs/` is classified by the question a document answers and whether readers must follow it, never by author or audience. Only folders that currently hold content exist here; create `guide/`, `templates/`, or `miscellaneous/` when a document needs them.

| Folder | Answers | Binding | Examples |
| --- | --- | --- | --- |
| `specs/` | How the system works exactly: architecture, schema, data flow, behavior | Descriptive; authoritative | architecture, features, backup/sync, account recovery |
| `rules/` | What must not regress; what to verify before delivery | Must follow | legacy import classification rules |
| `workflows/` | How to do one repo task end to end, in order | Follow the steps | historical transfer repair |
| `guide/` | Knowledge for judgment: principles, impact maps, maintenance and troubleshooting notes | Apply with judgment | (none yet) |
| `templates/` | Fill-in templates used inside this repo | Optional; results still follow contracts | (none yet) |
| `design/` | Why it was designed this way: principles, trade-offs, decisions, evolution | Explains; not binding | design decisions |
| `tech/` | Which technologies are used and how they are implemented now | Descriptive | tech stack, engineering optimizations |
| `agents/` | Portable agent guardrails, Evals, workflows, failure log | Per file | the one exception folder; see below |
| `miscellaneous/` | Reference material that fits no category above | Not binding | (none yet) |
| `local/` | Private or machine-only notes and drafts | Not binding; ignored by Git, and committed docs never link here | — |

Placement rules:

- **Procedure vs knowledge vs condition**: a fixed end-to-end sequence goes to `workflows/`; judgment principles and impact maps go to `guide/`; conditions the result must satisfy go to `specs/` or `rules/`. Workflows and guides link to specs instead of copying schemas.
- **Spec vs rules**: definitions live only in `specs/` (one topic spec per topic; `architecture-spec.md` gives the system overview and links). Each rule states what must not regress and links to the spec section for details; repo-wide invariants stay in [AGENTS.md](../AGENTS.md#repo-wide-non-regression-invariants).
- **Workflow vs skill**: decided by portability, not by attachments. This repo has no `skills/` folder; repo-only procedures go to `workflows/`. One procedure has one home.
- **Requirement vs origin**: the requirement lives in `rules/` or `specs/`; how it came about lives in `design/`, linked both ways.
- **Templates**: `templates/` holds this repo's own templates only. The portable documentation templates this structure follows are maintained outside this repo (in the Ludwigia Toolkit).
- **Backlog**: unfinished engineering work lives in the root `TODO.md`, not in `docs/`.
- **`agents/` exception**: it mirrors a portable template pack whose content is reusable across repos, so it stays a separate folder; each file still maps to a purpose (guardrails = rules, workflows = workflow, evals = acceptance, provenance = record). Link to `AGENTS.md` and `rules/` instead of repeating them.

## Maintenance

- Update only documents actually affected; do not maintain a file-by-file index.
- Update this page when routing or classification changes; update the root `README.md` Repository Map only when a folder's responsibility changes.
- Use kebab-case. File names carry their category suffix (`README.md` excepted): `-spec.md`, `-rules.md`, `-workflow.md`, `-guide.md`, `-templates.md`, `-design.md`; cross-topic design docs may start with `design-` instead (`design-decisions.md`). `tech/` and `miscellaneous/` have no suffix; `agents/` names follow the template pack.
