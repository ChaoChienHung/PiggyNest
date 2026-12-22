"""Fetch daily web exchange rates from Frankfurter (https://frankfurter.dev).

One request returns every currency against TWD, so it never reveals which currencies a user holds.
A failed fetch keeps the last saved quotes; callers show their date.
"""
from datetime import date, datetime, timedelta, timezone
from decimal import Context, Decimal
import logging
import re
import threading
from typing import Optional

import httpx
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.market_rate import MarketRate

logger = logging.getLogger(__name__)

MARKET_RATES_URL = "https://api.frankfurter.dev/v2/rates"
TIMEOUT_SECONDS = 5.0
RETRY_AFTER = timedelta(minutes=10)
# The provider quotes about five significant digits.
_PRECISION = Context(prec=6)
_CODE = re.compile(r"[A-Z]{3}")

_lock = threading.Lock()
_last_failure: Optional[datetime] = None


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def fetch_market_rates() -> dict[str, tuple[Decimal, date]]:
    """Return {currency: (NTD per unit, quote date)}; raise if the response is unusable."""
    response = httpx.get(MARKET_RATES_URL, params={"base": "TWD"}, timeout=TIMEOUT_SECONDS)
    response.raise_for_status()
    quotes = {}
    for item in response.json():
        code, per_twd = item["quote"], Decimal(str(item["rate"]))
        if item["base"] != "TWD" or code == "TWD" or not _CODE.fullmatch(code):
            continue
        if not per_twd.is_finite() or per_twd <= 0:
            continue
        quotes[code] = (_PRECISION.divide(Decimal(1), per_twd), date.fromisoformat(item["date"]))
    if not quotes:
        raise ValueError("The rate provider returned no usable rates")
    return quotes


def refresh_market_rates_if_stale(db: Session) -> None:
    """Fetch at most once per UTC day; after a failure, wait before trying again."""
    global _last_failure
    if not settings.MARKET_RATES_ENABLED:
        return
    with _lock:
        now = _now()
        fetched_at = db.scalar(select(func.max(MarketRate.fetched_at)))
        if fetched_at and fetched_at.date() >= now.date():
            return
        if _last_failure and now - _last_failure < RETRY_AFTER:
            return
        try:
            quotes = fetch_market_rates()
        except (httpx.HTTPError, ValueError, ArithmeticError, KeyError, TypeError) as error:
            _last_failure = now
            logger.warning("Could not fetch web exchange rates: %s", error)
            return
        try:
            saved = {row.currency: row for row in db.scalars(select(MarketRate))}
            for code, (rate, rate_date) in quotes.items():
                row = saved.get(code)
                if row is None:
                    row = MarketRate(currency=code)
                    db.add(row)
                row.rate_to_ntd, row.rate_date, row.fetched_at = rate, rate_date, now
            db.commit()
            _last_failure = None
        except SQLAlchemyError as error:
            db.rollback()
            _last_failure = now
            logger.warning("Could not save web exchange rates: %s", error)
