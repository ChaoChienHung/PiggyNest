"""Estimate an amount in another currency from the user's saved display rates.

Rates are stored as NTD per one unit of a currency (`currency_rates.rate_to_ntd`); NTD is the
reference currency. Estimates are used only to pre-fill a cross-currency Pending Cart item and
to preview future occurrences; the owner confirms the final amount, which is what gets posted.
"""
from decimal import ROUND_HALF_UP, Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.models.currency_rate import CurrencyRate

REFERENCE_CURRENCY = "NTD"


def rates_to_ntd(db: Session, user_id: int) -> dict[str, Decimal]:
    rates = {REFERENCE_CURRENCY: Decimal(1)}
    for rate in db.query(CurrencyRate).filter(CurrencyRate.user_id == user_id):
        rates[rate.currency] = Decimal(rate.rate_to_ntd)
    return rates


def estimate_minor(
    amount_minor: int, from_currency: str, to_currency: str, rates: dict[str, Decimal],
) -> Optional[int]:
    """Convert signed minor units, rounding half away from zero to a cent; None if a rate is missing."""
    if from_currency == to_currency:
        return amount_minor
    source = rates.get(from_currency)
    target = rates.get(to_currency)
    if source is None or target is None:
        return None
    value = Decimal(amount_minor) * source / target
    return int(value.quantize(Decimal(1), rounding=ROUND_HALF_UP))
