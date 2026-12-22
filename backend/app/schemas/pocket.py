from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field, field_validator

from app.core.money import to_minor_units


class PocketUpdate(BaseModel):
    """``amount`` is what the pocket holds now, not a difference."""

    name: str
    amount: Decimal = Decimal("0")
    goal: Optional[Decimal] = None
    # The user's local day; the difference is recorded on it.
    day: Optional[date] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        name = " ".join(value.split())
        if not name:
            raise ValueError("Pocket name cannot be empty")
        if len(name) > 100:
            raise ValueError("Pocket name must be at most 100 characters")
        return name

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, value: Decimal) -> Decimal:
        if not value.is_finite() or value < 0:
            raise ValueError("Pocket amount cannot be negative")
        to_minor_units(value)
        return value

    @field_validator("goal")
    @classmethod
    def validate_goal(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        if not value.is_finite() or value <= 0:
            raise ValueError("Goal must be greater than 0")
        to_minor_units(value)
        return value


class PocketCreate(PocketUpdate):
    piggy_bank_id: int = Field(..., gt=0)


class PocketChangeResponse(BaseModel):
    day: date
    amount: float


class PocketResponse(BaseModel):
    id: int
    piggy_bank_id: int
    name: str
    goal: Optional[float]
    amount: float
    # Adjustments after the starting amount; plan targets count these.
    changes: list[PocketChangeResponse]
