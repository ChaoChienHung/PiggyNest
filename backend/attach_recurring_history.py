"""Turn owner-reviewed past transactions into the history of a new recurring schedule.

Dry run by default; pass --apply to commit. Run from backend/, e.g.:
python attach_recurring_history.py --user-id 2 --bank-id 8 --amount -30.84 --category Software \
    --description "Claude Pro Subscription Fee" --start-date 2026-09-19 --next-run-date 2027-01-19 \
    --tx 1794 1722 2386 6047 [--status stopped] [--apply]
"""
import argparse

from app.db.base import engine
from app.db.migrations import run_migrations
from app.db.session import SessionLocal
from app.domain.recurring_history import attach_history


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--user-id", type=int, required=True)
    parser.add_argument("--bank-id", type=int, required=True)
    parser.add_argument("--amount", type=float, required=True, help="Signed amount in the PiggyBank's currency")
    parser.add_argument("--type", default="expense")
    parser.add_argument("--category")
    parser.add_argument("--description")
    parser.add_argument("--frequency", default="monthly", choices=["daily", "weekly", "monthly", "yearly"])
    parser.add_argument("--start-date", required=True, help="Sets the anchor day, YYYY-MM-DD")
    parser.add_argument("--next-run-date", required=True)
    parser.add_argument("--status", default="active", choices=["active", "paused", "stopped"])
    parser.add_argument("--tx", type=int, nargs="+", required=True, help="Transaction IDs to attach")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    run_migrations(engine)
    with SessionLocal() as db:
        try:
            rule = attach_history(
                db, user_id=args.user_id, piggy_bank_id=args.bank_id, amount=args.amount,
                tx_type=args.type, category=args.category, description=args.description,
                frequency=args.frequency, start_date=args.start_date, next_run_date=args.next_run_date,
                transaction_ids=args.tx, status=args.status,
            )
            summary = (f"Schedule '{args.description}' on bank {args.bank_id}: {args.amount} {args.frequency}, "
                       f"status {args.status}, next run {args.next_run_date}, {len(args.tx)} past entries linked")
            if args.apply:
                db.commit()
                print(f"Applied (rule {rule.id}). {summary}")
            else:
                db.rollback()
                print(f"Dry run, nothing written. {summary}")
        except Exception:
            db.rollback()
            raise


if __name__ == "__main__":
    main()
