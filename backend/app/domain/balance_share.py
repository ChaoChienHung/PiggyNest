"""Amounts entered as a percentage of a PiggyBank's balance."""
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Optional

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.transaction import Transaction

# Percentages are stored as whole millionths of one percent: 1.5% is 1_500_000.
MICROS_PER_PERCENT = 1_000_000
MAX_PERCENT = 100


def percent_to_micros(value) -> int:
    """Validate a signed percentage and convert it to millionths of one percent."""
    try:
        percent = Decimal(str(value))
        micros = percent * MICROS_PER_PERCENT
        if not percent.is_finite() or micros != micros.to_integral_value():
            raise ValueError("Percentage must have at most six decimal places")
    except InvalidOperation as exc:
        raise ValueError("Percentage must be a finite number") from exc
    if percent == 0 or abs(percent) > MAX_PERCENT:
        raise ValueError("Percentage must be above 0 and at most 100")
    return int(micros)


def share_of_balance(balance_minor: int, percent_micros: int) -> int:
    """The signed share of a balance in minor units, half a cent rounded away from zero.

    The percentage's sign is the direction of the money. A balance of zero or below has no share,
    so an overdraft never turns income into spending or the other way round.
    """
    if balance_minor <= 0:
        return 0
    share = Decimal(balance_minor) * Decimal(abs(percent_micros)) / (100 * MICROS_PER_PERCENT)
    minor = int(share.quantize(Decimal(1), rounding=ROUND_HALF_UP))
    return minor if percent_micros > 0 else -minor


def balance_on(db: Session, piggy_bank_id: int, day: Optional[str] = None) -> int:
    """Settled balance in minor units at the end of `day` (YYYY-MM-DD, default today)."""
    return int(
        db.query(func.coalesce(func.sum(Transaction.amount_minor), 0))
        .filter(
            Transaction.piggy_bank_id == piggy_bank_id,
            func.date(Transaction.date) <= (day or date.today().isoformat())[:10],
        )
        .scalar()
    )
