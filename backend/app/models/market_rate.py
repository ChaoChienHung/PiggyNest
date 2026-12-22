from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import Date, DateTime, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class MarketRate(Base):
    """Latest web quote in NTD for one unit of a currency, shared by all users."""

    __tablename__ = "market_rates"

    currency: Mapped[str] = mapped_column(String(10), primary_key=True)
    rate_to_ntd: Mapped[Decimal] = mapped_column(Numeric(24, 12), nullable=False)
    rate_date: Mapped[date] = mapped_column(Date, nullable=False)
    fetched_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
