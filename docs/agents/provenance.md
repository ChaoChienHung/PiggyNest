# Provenance & Failure Log

Record recurring agent pitfalls, failed prompts/experiments, and the durable guardrails created in response.

| Date | Workflow / Change | What was tried / failed | Durable fix / Guardrail |
| --- | --- | --- | --- |
| 2026-11-20 | Backend launch | The local `venv/bin/uvicorn` script pointed to Python 3.15 and crashed importing pinned SQLAlchemy 2.0.20. | README launch commands use `venv/bin/python -m uvicorn`; new environments use Python 3.12. |
| 2026-11-20 | Python bytecode tracking | 23 `.pyc` files were tracked and Python 3.15 runs left dirty `__pycache__` changes. | `.gitignore` ignores `__pycache__/` and `*.py[cod]`; see [engineering optimizations](../tech/engineering-optimizations.md). |
| 2026-12-02 | Documentation layout | Flat `docs/` files and a separate `docs/backlog.md` duplicated routing and backlog ownership. | Adopted the portable documentation paradigm: classified `docs/` folders, backlog merged into `TODO.md`, single ownership map in `README.md`. |

| 2026-12-13 | Editing an Alembic migration | The owner's `uvicorn --reload` backend (pointed at the private vault) re-imported `app.main`, whose `run_migrations` applied an unfinished `0005` revision to the real `piggynest.db`; renaming that revision later left the DB on an unknown revision and the backend stopped responding. | Before editing `backend/migrations/` or models, check for a running `--reload` backend (`ps aux \| grep uvicorn`) and ask the owner to stop it, or build the change in a separate `git worktree` outside the repo and copy it in only when final; test against a temporary `DATABASE_URL` only. |

<!-- Append new rows above as workflows evolve. -->
