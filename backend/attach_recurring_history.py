"""Turn owner-reviewed past transactions into the history of a new recurring schedule.

Dry run by default; pass --apply to commit. Run from backend/, e.g.:
python attach_recurring_history.py --user-id 1 --bank-id 1 --amount -9.99 --category Software \
    --description "Music subscription" --start-date 2026-01-15 --next-run-date 2026-04-15 \
    --tx 11 12 13 [--status stopped] [--apply]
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
    size = parser.add_mutually_exclusive_group(required=True)
    size.add_argument("--amount", type=float,
                      help="Signed amount in --currency (default: the PiggyBank's currency)")
    size.add_argument("--balance-percent", type=float,
                      help="Signed percentage of the PiggyBank's balance, worked out at each run")
    parser.add_argument("--currency", help="Charge currency when it differs from the PiggyBank's")
    parser.add_argument("--requires-confirmation", action="store_true", help="Stage each future run in the Pending Cart")
    parser.add_argument("--flexible-date", action="store_true",
                        help="Real date varies: stage runs on the first day of each period with the date left open")
    parser.add_argument("--type", default="expense")
    parser.add_argument("--category")
    parser.add_argument("--description")
    parser.add_argument("--frequency", default="monthly", choices=["daily", "weekly", "monthly", "yearly"])
    parser.add_argument("--interval", type=int, default=1, help="Repeat every N periods")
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
                balance_percent=args.balance_percent, interval=args.interval,
                tx_type=args.type, category=args.category, description=args.description,
                frequency=args.frequency, start_date=args.start_date, next_run_date=args.next_run_date,
                transaction_ids=args.tx, status=args.status, currency=args.currency,
                requires_confirmation=args.requires_confirmation, flexible_date=args.flexible_date,
            )
            size = (f"{args.amount} {args.currency or ''}" if args.balance_percent is None
                    else f"{args.balance_percent}% of the balance")
            summary = (f"Schedule '{args.description}' on bank {args.bank_id}: {size} {args.frequency} (every {args.interval}), "
                       f"confirm each run {rule.requires_confirmation}, flexible date {rule.flexible_date}, "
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
