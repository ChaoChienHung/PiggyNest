from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.money import to_minor_units

IncomeMode = Literal["actual", "manual"]


def _validate_percentage(value: Decimal, *, allow_zero: bool) -> Decimal:
    if not value.is_finite():
        raise ValueError("Percentage must be a finite number")
    if value != value.quantize(Decimal("0.01")):
        raise ValueError("Percentage must have at most two decimal places")
    if allow_zero:
        if value < Decimal("0") or value > Decimal("100"):
            raise ValueError("Percentage must be between 0 and 100")
    else:
        if value <= Decimal("0") or value > Decimal("100"):
            raise ValueError("Percentage must be greater than 0 and at most 100")
    return value


class PlanAllocationIn(BaseModel):
    name: str = Field(..., max_length=100)
    percentage: Decimal
    categories: list[str] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Allocation name cannot be empty")
        if len(trimmed) > 100:
            raise ValueError("Allocation name must be at most 100 characters")
        return trimmed

    @field_validator("percentage")
    @classmethod
    def validate_percentage(cls, value: Decimal) -> Decimal:
        return _validate_percentage(value, allow_zero=False)

    @field_validator("categories")
    @classmethod
    def validate_categories(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw in values:
            trimmed = raw.strip()
            if not trimmed:
                continue
            key = trimmed.casefold()
            if key not in seen:
                seen.add(key)
                cleaned.append(trimmed)
        return cleaned


class PlanAllocationResponse(BaseModel):
    id: int
    name: str
    percentage: float
    categories: list[str]
    sort_order: int


class MonthlyPlanUpdate(BaseModel):
    income_mode: IncomeMode = "actual"
    manual_income: Optional[Decimal] = None
    savings_target_pct: Decimal = Decimal("20.00")
    allocations: list[PlanAllocationIn] = Field(default_factory=list)

    @field_validator("manual_income")
    @classmethod
    def validate_manual_income(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        if value < Decimal("0"):
            raise ValueError("Manual income cannot be negative")
        to_minor_units(value)
        return value

    @field_validator("savings_target_pct")
    @classmethod
    def validate_savings_target(cls, value: Decimal) -> Decimal:
        return _validate_percentage(value, allow_zero=True)

    @model_validator(mode="after")
    def validate_plan_totals_and_uniqueness(self) -> "MonthlyPlanUpdate":
        if self.income_mode == "manual":
            if self.manual_income is None or self.manual_income <= Decimal("0"):
                raise ValueError("Manual income must be greater than 0 when income_mode is 'manual'")

        total_pct = self.savings_target_pct + sum(
            (item.percentage for item in self.allocations), Decimal("0")
        )
        if total_pct > Decimal("100.00"):
            raise ValueError("Savings target plus allocation percentages cannot exceed 100%")

        seen_names: set[str] = set()
        seen_categories: dict[str, str] = {}
        for item in self.allocations:
            name_key = item.name.casefold()
            if name_key in seen_names:
                raise ValueError(f"Duplicate allocation name: {item.name}")
            seen_names.add(name_key)

            for cat in item.categories:
                cat_key = cat.casefold()
                if cat_key in seen_categories:
                    raise ValueError(
                        f"Category '{cat}' is already assigned to '{seen_categories[cat_key]}'"
                    )
                seen_categories[cat_key] = item.name

        return self


class MonthlyPlanResponse(BaseModel):
    exists: bool
    income_mode: IncomeMode
    manual_income: Optional[float]
    savings_target_pct: float
    allocations: list[PlanAllocationResponse]
    updated_at: Optional[datetime] = None


class FinanceNoteCreate(BaseModel):
    title: str = Field(..., max_length=200)
    content: str = ""
    is_pinned: bool = False

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Title cannot be empty")
        if len(trimmed) > 200:
            raise ValueError("Title must be at most 200 characters")
        return trimmed


class FinanceNoteUpdate(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    content: Optional[str] = None
    is_pinned: Optional[bool] = None

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        trimmed = value.strip()
        if not trimmed:
            raise ValueError("Title cannot be empty")
        if len(trimmed) > 200:
            raise ValueError("Title must be at most 200 characters")
        return trimmed


class FinanceNoteResponse(BaseModel):
    id: int
    title: str
    content: str
    is_pinned: bool
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None
