"""Choose the exchange rates a user sees and estimate amounts with them.

Rates are NTD per one unit of a currency; NTD is the reference currency. For each currency the
user's own rate wins, then the daily web rate, then the seeded default. Estimates are used only to pre-fill a cross-currency Pending Cart item and
to preview future occurrences; the owner confirms the final amount, which is what gets posted.
"""
from dataclasses import dataclass
from datetime import datetime, time
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal, Optional

from sqlalchemy.orm import Session

from app.models.currency_rate import CurrencyRate
from app.models.market_rate import MarketRate

REFERENCE_CURRENCY = "NTD"


@dataclass
class EffectiveRate:
    currency: str
    rate_to_ntd: Decimal
    source: Literal["manual", "web", "default"]
    updated_at: datetime
    web_rate_to_ntd: Optional[Decimal] = None


def effective_rates(db: Session, user_id: int) -> list[EffectiveRate]:
    """One rate per currency, sorted by currency: manual, then web, then default."""
    rates = {}
    for web in db.query(MarketRate):
        value = Decimal(web.rate_to_ntd).normalize()
        rates[web.currency] = EffectiveRate(
            web.currency, value, "web", datetime.combine(web.rate_date, time()), value,
        )
    for own in db.query(CurrencyRate).filter(CurrencyRate.user_id == user_id):
        web = rates.get(own.currency)
        if own.is_default and web:
            continue
        rates[own.currency] = EffectiveRate(
            own.currency, Decimal(own.rate_to_ntd), "default" if own.is_default else "manual",
            own.updated_at, web.web_rate_to_ntd if web else None,
        )
    return [rates[currency] for currency in sorted(rates)]


def rates_to_ntd(db: Session, user_id: int) -> dict[str, Decimal]:
    rates = {REFERENCE_CURRENCY: Decimal(1)}
    for rate in effective_rates(db, user_id):
        rates[rate.currency] = rate.rate_to_ntd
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
