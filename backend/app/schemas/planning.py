from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

from app.core.money import to_minor_units

IncomeMode = Literal["actual", "manual"]
PlanPeriod = Literal["daily", "weekly", "monthly", "yearly"]
AllocationKind = Literal["cap", "target"]

HUNDRED = Decimal("100")
# 1 year = 12 months = 365 days, 1 week = 7 days; amounts convert through their yearly total.
PERIODS_PER_YEAR: dict[str, Decimal] = {
    "daily": Decimal(365),
    "weekly": Decimal(365) / Decimal(7),
    "monthly": Decimal(12),
    "yearly": Decimal(1),
}
# Converted shares are not exact decimals (e.g. weekly → monthly); allow only division noise.
SHARE_TOLERANCE = Decimal("1e-9")


def convert_period_amount(amount: Decimal, source: str, target: str) -> Decimal:
    return amount * PERIODS_PER_YEAR[source] / PERIODS_PER_YEAR[target]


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
    """A cap ("at most", measured by categories) or a target ("at least", measured by the
    balance of PiggyBanks or of savings pockets), sized as a percentage of income or a fixed amount per item period.

    ``period`` defaults to the plan's period when omitted.
    """

    name: str = Field(..., max_length=100)
    kind: AllocationKind = "cap"
    period: Optional[PlanPeriod] = None
    percentage: Optional[Decimal] = None
    amount: Optional[Decimal] = None
    categories: list[str] = Field(default_factory=list)
    piggy_bank_ids: list[int] = Field(default_factory=list)
    pocket_ids: list[int] = Field(default_factory=list)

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

    @field_validator("piggy_bank_ids", "pocket_ids")
    @classmethod
    def validate_linked_ids(cls, values: list[int]) -> list[int]:
        return list(dict.fromkeys(values))

    @model_validator(mode="after")
    def validate_size(self) -> "PlanAllocationIn":
        if (self.percentage is None) == (self.amount is None):
            raise ValueError(f"Allocation '{self.name}' needs exactly one of percentage or amount")
        if self.kind == "target":
            if bool(self.piggy_bank_ids) == bool(self.pocket_ids):
                raise ValueError(f"Target '{self.name}' needs either PiggyBanks or savings pockets to save into")
            if self.categories:
                raise ValueError(f"Target '{self.name}' is measured by PiggyBanks, not categories")
        elif self.piggy_bank_ids or self.pocket_ids:
            raise ValueError(f"Cap '{self.name}' is measured by categories, not PiggyBanks")
        return self


class PlanAllocationResponse(BaseModel):
    id: int
    name: str
    kind: AllocationKind
    period: PlanPeriod
    percentage: Optional[float]
    amount: Optional[float]
    categories: list[str]
    piggy_bank_ids: list[int]
    pocket_ids: list[int]
    sort_order: int


class MonthlyPlanUpdate(BaseModel):
    name: str = Field(default="My Plan", max_length=100)
    period: PlanPeriod = "monthly"
    start_date: date = Field(default_factory=date.today)
    income_mode: IncomeMode = "actual"
    manual_income: Optional[Decimal] = None
    is_active: Optional[bool] = None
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
            if item.period is None:
                item.period = self.period
            if item.percentage is not None:
                total_pct += item.percentage
            elif item.amount is not None and self.manual_income:
                per_plan_period = convert_period_amount(item.amount, item.period, self.period)
                total_pct += per_plan_period * HUNDRED / self.manual_income
        if total_pct > HUNDRED + SHARE_TOLERANCE:
            raise ValueError("Allocations cannot exceed 100% of the income base")

        seen_names: set[str] = set()
        seen_categories: dict[str, str] = {}
        seen_banks: dict[int, str] = {}
        seen_pockets: dict[int, str] = {}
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

            # The same money must count for one target only.
            for bank_id in item.piggy_bank_ids:
                if bank_id in seen_banks:
                    raise ValueError(f"A PiggyBank is already linked to '{seen_banks[bank_id]}'")
                seen_banks[bank_id] = item.name
            for pocket_id in item.pocket_ids:
                if pocket_id in seen_pockets:
                    raise ValueError(f"A savings pocket is already linked to '{seen_pockets[pocket_id]}'")
                seen_pockets[pocket_id] = item.name

        return self


class MonthlyPlanCreate(MonthlyPlanUpdate):
    is_active: bool = False


class PlanActiveUpdate(BaseModel):
    is_active: bool
    # Optional new cycle 0, so a re-enabled plan does not carry the cycles it was disabled for.
    start_date: Optional[date] = None


class MonthlyPlanResponse(BaseModel):
    exists: bool
    id: Optional[int] = None
    name: str
    period: PlanPeriod
    start_date: date
    income_mode: IncomeMode
    manual_income: Optional[float]
    is_active: bool = False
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
