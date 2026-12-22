from datetime import date
from decimal import Decimal
from typing import Optional

from pydantic import BaseModel, Field, field_validator

from app.core.money import to_minor_units


class GoalUpdate(BaseModel):
    """``amount`` is what the goal holds now, not a difference."""

    name: str
    amount: Decimal = Decimal("0")
    target: Optional[Decimal] = None
    # The user's local day; the difference is recorded on it.
    day: Optional[date] = None

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        name = " ".join(value.split())
        if not name:
            raise ValueError("Goal name cannot be empty")
        if len(name) > 100:
            raise ValueError("Goal name must be at most 100 characters")
        return name

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, value: Decimal) -> Decimal:
        if not value.is_finite() or value < 0:
            raise ValueError("Goal amount cannot be negative")
        to_minor_units(value)
        return value

    @field_validator("target")
    @classmethod
    def validate_target(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        if not value.is_finite() or value <= 0:
            raise ValueError("Target must be greater than 0")
        to_minor_units(value)
        return value


class GoalCreate(GoalUpdate):
    # Fixed once created: every amount of the goal is in it.
    currency: str = Field(..., min_length=1, max_length=10)


class GoalChangeResponse(BaseModel):
    day: date
    amount: float


class GoalResponse(BaseModel):
    id: int
    name: str
    currency: str
    target: Optional[float]
    amount: float
    # Adjustments after the starting amount; plan targets count these.
    changes: list[GoalChangeResponse]
