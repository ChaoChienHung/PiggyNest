from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.money import to_minor_units

IncomeMode = Literal["actual", "manual"]
PlanPeriod = Literal["daily", "weekly", "monthly", "yearly"]

HUNDRED = Decimal("100")


def _validate_percentage(value: Decimal, *, allow_zero: bool) -> Decimal:
    if not value.is_finite():
        raise ValueError("Percentage must be a finite number")
    if value != value.quantize(Decimal("0.01")):
        raise ValueError("Percentage must have at most two decimal places")
    if allow_zero:
        if value < Decimal("0") or value > HUNDRED:
            raise ValueError("Percentage must be between 0 and 100")
    else:
        if value <= Decimal("0") or value > HUNDRED:
            raise ValueError("Percentage must be greater than 0 and at most 100")
    return value


def _trim_name(value: str, label: str) -> str:
    trimmed = value.strip()
    if not trimmed:
        raise ValueError(f"{label} cannot be empty")
    if len(trimmed) > 100:
        raise ValueError(f"{label} must be at most 100 characters")
    return trimmed


class PlanAllocationIn(BaseModel):
    """A budget cap sized either as a percentage of income or as a fixed amount per plan period."""

    name: str = Field(..., max_length=100)
    percentage: Optional[Decimal] = None
    amount: Optional[Decimal] = None
    categories: list[str] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _trim_name(value, "Allocation name")

    @field_validator("percentage")
    @classmethod
    def validate_percentage(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        return _validate_percentage(value, allow_zero=False)

    @field_validator("amount")
    @classmethod
    def validate_amount(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        if value <= Decimal("0"):
            raise ValueError("Allocation amount must be greater than 0")
        to_minor_units(value)
        return value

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

    @model_validator(mode="after")
    def validate_size(self) -> "PlanAllocationIn":
        if (self.percentage is None) == (self.amount is None):
            raise ValueError(f"Allocation '{self.name}' needs exactly one of percentage or amount")
        return self


class PlanAllocationResponse(BaseModel):
    id: int
    name: str
    percentage: Optional[float]
    amount: Optional[float]
    categories: list[str]
    sort_order: int


class MonthlyPlanUpdate(BaseModel):
    name: str = Field(default="My Plan", max_length=100)
    period: PlanPeriod = "monthly"
    start_date: date = Field(default_factory=date.today)
    income_mode: IncomeMode = "actual"
    manual_income: Optional[Decimal] = None
    allocations: list[PlanAllocationIn] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _trim_name(value, "Plan name")

    @field_validator("manual_income")
    @classmethod
    def validate_manual_income(cls, value: Optional[Decimal]) -> Optional[Decimal]:
        if value is None:
            return None
        if value < Decimal("0"):
            raise ValueError("Manual income cannot be negative")
        to_minor_units(value)
        return value

    @model_validator(mode="after")
    def validate_plan_totals_and_uniqueness(self) -> "MonthlyPlanUpdate":
        if self.income_mode == "manual":
            if self.manual_income is None or self.manual_income <= Decimal("0"):
                raise ValueError("Manual income must be greater than 0 when income_mode is 'manual'")

        has_fixed = any(item.amount is not None for item in self.allocations)
        if has_fixed and self.income_mode != "manual":
            raise ValueError("Fixed-amount allocations require income_mode 'manual' with an expected income")

        total_pct = Decimal("0")
        for item in self.allocations:
            if item.percentage is not None:
                total_pct += item.percentage
            elif item.amount is not None and self.manual_income:
                total_pct += item.amount * HUNDRED / self.manual_income
        if total_pct > HUNDRED:
            raise ValueError("Allocations cannot exceed 100% of the income base")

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
    id: Optional[int] = None
    name: str
    period: PlanPeriod
    start_date: date
    income_mode: IncomeMode
    manual_income: Optional[float]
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
