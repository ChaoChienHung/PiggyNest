from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field, ValidationInfo, field_validator, model_validator

from app.core.money import to_minor_units

IncomeMode = Literal["actual", "manual"]
PlanPeriod = Literal["daily", "weekly", "monthly", "yearly"]
AllocationKind = Literal["cap", "target", "goal"]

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


def clean_categories(values: list[str]) -> list[str]:
    """Trim names and drop blanks and repeats (ignoring case)."""
    cleaned: dict[str, str] = {}
    for raw in values:
        if raw.strip():
            cleaned.setdefault(raw.strip().casefold(), raw.strip())
    return list(cleaned.values())


class PlanAllocationIn(BaseModel):
    """A cap ("at most", measured by categories) or a target ("at least", measured by the
    balance of PiggyBanks), sized as a percentage of income or a fixed amount per item period.

    ``period`` defaults to the plan's period when omitted. ``limit`` is the most a cap may hold, or the
    amount to reach for a goal item whose goal does not exist yet.
    """

    name: str = Field(..., max_length=100)
    kind: AllocationKind = "cap"
    period: Optional[PlanPeriod] = None
    percentage: Optional[Decimal] = None
    amount: Optional[Decimal] = None
    categories: list[str] = Field(default_factory=list)
    piggy_bank_ids: list[int] = Field(default_factory=list)
    goal_ids: list[int] = Field(default_factory=list)
    limit: Optional[Decimal] = None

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

    @field_validator("amount", "limit")
    @classmethod
    def validate_amount(cls, value: Optional[Decimal], info: ValidationInfo) -> Optional[Decimal]:
        if value is None:
            return None
        if not value.is_finite() or value <= Decimal("0"):
            raise ValueError(f"Allocation {info.field_name} must be greater than 0")
        to_minor_units(value)
        return value

    @field_validator("categories")
    @classmethod
    def validate_categories(cls, values: list[str]) -> list[str]:
        return clean_categories(values)

    @field_validator("piggy_bank_ids", "goal_ids")
    @classmethod
    def validate_linked_ids(cls, values: list[int]) -> list[int]:
        return list(dict.fromkeys(values))

    @model_validator(mode="after")
    def validate_size(self) -> "PlanAllocationIn":
        if (self.percentage is None) == (self.amount is None):
            raise ValueError(f"Allocation '{self.name}' needs exactly one of percentage or amount")
        links = {"cap": self.categories, "target": self.piggy_bank_ids, "goal": self.goal_ids}
        if self.kind == "target" and not self.piggy_bank_ids:
            raise ValueError(f"Target '{self.name}' needs a PiggyBank to save into")
        if self.kind == "goal" and not self.goal_ids and self.limit is None:
            raise ValueError(f"Goal item '{self.name}' needs a goal to fill, or an amount to reach for a new one")
        if self.limit is not None and (self.kind == "target" or self.goal_ids):
            raise ValueError(f"'{self.name}' cannot have a limit: only caps and goal items without a goal use one")
        if any(values for kind, values in links.items() if kind != self.kind):
            raise ValueError(
                f"'{self.name}' may link only one of: categories (cap), PiggyBanks (target), goals (goal)"
            )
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
    goal_ids: list[int]
    limit: Optional[float] = None
    sort_order: int


class MonthlyPlanUpdate(BaseModel):
    name: str = Field(default="My Plan", max_length=100)
    period: PlanPeriod = "monthly"
    start_date: date = Field(default_factory=date.today)
    income_mode: IncomeMode = "actual"
    manual_income: Optional[Decimal] = None
    income_categories: list[str] = Field(default_factory=list)
    is_active: Optional[bool] = None
    allocations: list[PlanAllocationIn] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        return _trim_name(value, "Plan name")

    @field_validator("income_categories")
    @classmethod
    def validate_income_categories(cls, values: list[str]) -> list[str]:
        return clean_categories(values)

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

        total = Decimal("0")
        for item in self.allocations:
            if item.period is None:
                item.period = self.period
            if item.percentage is not None:
                total += item.percentage
            elif item.amount is not None and self.manual_income:
                per_plan_period = convert_period_amount(item.amount, item.period, self.period)
                total += per_plan_period * HUNDRED / self.manual_income
        if total > HUNDRED + SHARE_TOLERANCE:
            raise ValueError("Allocations cannot exceed 100% of the income base")

        seen_names: set[str] = set()
        seen_categories: dict[str, str] = {}
        seen_banks: dict[int, str] = {}
        seen_goals: dict[int, str] = {}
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
            for goal_id in item.goal_ids:
                if goal_id in seen_goals:
                    raise ValueError(f"A goal is already linked to '{seen_goals[goal_id]}'")
                seen_goals[goal_id] = item.name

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
    income_categories: list[str] = Field(default_factory=list)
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
