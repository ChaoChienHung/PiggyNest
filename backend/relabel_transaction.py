"""Change the description of one owner-reviewed transaction, nothing else.

Dry run by default; pass --apply to commit. Run from backend/, e.g.:
python relabel_transaction.py --user-id 2 --tx 232 --description "Rental agent fee" [--apply]
Amount, date, type, category, and links are never touched.
"""
import argparse
from typing import Optional, Tuple

from app.db.session import SessionLocal
from app.models.piggy_bank import PiggyBank
from app.models.transaction import Transaction


def relabel(db, user_id: int, tx_id: int, description: str) -> Tuple[Optional[str], str]:
    """Set one owned transaction's description; returns (before, after). Caller commits."""
    description = description.strip()
    if not description or len(description) > 255:
        raise ValueError("Description must be 1-255 characters")
    tx = (
        db.query(Transaction)
        .join(PiggyBank)
        .filter(Transaction.id == tx_id, PiggyBank.user_id == user_id)
        .first()
    )
    if tx is None:
        raise ValueError(f"Transaction {tx_id} not found for user {user_id}")
    before = tx.description
    tx.description = description
    db.flush()
    return before, description


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--user-id", type=int, required=True)
    parser.add_argument("--tx", type=int, required=True)
    parser.add_argument("--description", required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    with SessionLocal() as db:
        try:
            before, after = relabel(db, args.user_id, args.tx, args.description)
            if args.apply:
                db.commit()
            else:
                db.rollback()
        except Exception:
            db.rollback()
            raise
    print(f"{'Applied' if args.apply else 'Dry run, nothing written'}: transaction {args.tx} description {before!r} -> {after!r}")


if __name__ == "__main__":
    main()
