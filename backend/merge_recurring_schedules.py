"""Merge an ended recurring schedule's history into another schedule (e.g. rent that moved banks).

Dry run by default; pass --apply to commit. No transaction amount, date, or PiggyBank changes.
Run from backend/: python merge_recurring_schedules.py --user-id 2 --keep 2 --merge 3 [--apply]
"""
import argparse

from app.db.base import engine
from app.db.migrations import run_migrations
from app.db.session import SessionLocal
from app.domain.recurring_history import merge_schedules


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--user-id", type=int, required=True)
    parser.add_argument("--keep", type=int, required=True, help="Schedule that receives the history")
    parser.add_argument("--merge", type=int, required=True, help="Stopped or archived schedule to merge and remove")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    run_migrations(engine)
    with SessionLocal() as db:
        moved = merge_schedules(db, user_id=args.user_id, keep_id=args.keep, merge_id=args.merge)
        if args.apply:
            db.commit()
        else:
            db.rollback()
        print(f"{'Applied' if args.apply else 'Dry run, nothing written'}: "
              f"{moved} entries move from schedule {args.merge} to {args.keep}")


if __name__ == "__main__":
    main()
