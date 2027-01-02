from datetime import date as _date, datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.core.money import to_minor_units
from app.schemas.transaction import EntryType, check_one_size, valid_percent
from app.schemas.user import Currency

RecurrenceFrequency = Literal["daily", "weekly", "monthly", "yearly"]
RecurrenceStatus = Literal["active", "paused", "stopped", "archived"]


def _validate_iso_date(value: str) -> str:
    _date.fromisoformat(value[:10])
    return value[:10]


def _check_accounts(accounts: Optional[List["RecurringAccountInput"]]) -> None:
    if accounts is not None and len({a.piggy_bank_id for a in accounts}) != len(accounts):
        raise ValueError("Choose each PiggyBank only once")


class RecurringAccountInput(BaseModel):
    """One PiggyBank's signed part of the schedule's amount, in the schedule's currency.

    A schedule sized by `balance_percent` names its one PiggyBank without an amount.
    """

    piggy_bank_id: int
    amount: float = Field(default=0, allow_inf_nan=False)

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value: float) -> float:
        to_minor_units(value)
        return value


class RecurringRuleCreate(BaseModel):
    # Either one PiggyBank for the whole amount, or `accounts` splitting it.
    piggy_bank_id: Optional[int] = None
    accounts: Optional[List[RecurringAccountInput]] = Field(default=None, min_length=1)
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    # Signed share of the PiggyBank's settled balance, worked out again at each run, instead of `amount`.
    balance_percent: Optional[float] = Field(default=None, allow_inf_nan=False)
    type: EntryType = "expense"
    category: Optional[str] = None
    description: Optional[str] = None
    frequency: RecurrenceFrequency = "monthly"
    interval: int = Field(default=1, ge=1, le=365)
    start_date: str
    end_date: Optional[str] = None
    # The schedule's own currency for `amount`; omitted means the first PiggyBank's currency.
    currency: Optional[Currency] = None
    requires_confirmation: bool = False
    flexible_date: bool = False
    # Days ahead to notify the owner of each run; null for no reminder.
    remind_days: Optional[int] = Field(default=None, ge=1, le=30)
    # When attaching a rule to an already-created transaction, pass its ID so that
    # start_date is recorded as already executed instead of double-posting.
    initial_transaction_id: Optional[int] = None

    @model_validator(mode="after")
    def one_way_to_name_accounts(self) -> "RecurringRuleCreate":
        if (self.piggy_bank_id is None) == (self.accounts is None):
            raise ValueError("Give either piggy_bank_id or accounts")
        _check_accounts(self.accounts)
        check_one_size(self.amount, self.balance_percent)
        return self

    _valid_percent = field_validator("balance_percent")(valid_percent)

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value: Optional[float]) -> Optional[float]:
        if value is not None:
            to_minor_units(value)
        return value

    @field_validator("start_date")
    @classmethod
    def valid_start_date(cls, value: str) -> str:
        return _validate_iso_date(value)

    @field_validator("end_date")
    @classmethod
    def valid_end_date(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return None
        return _validate_iso_date(value)


class RecurringRuleUpdate(BaseModel):
    # Either one sets how the schedule is sized; the other is cleared.
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    # Signed share of the PiggyBank's settled balance, worked out again at each run, instead of `amount`.
    balance_percent: Optional[float] = Field(default=None, allow_inf_nan=False)
    type: Optional[EntryType] = None
    category: Optional[str] = None
    description: Optional[str] = None
    frequency: Optional[RecurrenceFrequency] = None
    interval: Optional[int] = Field(default=None, ge=1, le=365)
    next_run_date: Optional[str] = None
    end_date: Optional[str] = None
    status: Optional[RecurrenceStatus] = None
    currency: Optional[Currency] = None
    requires_confirmation: Optional[bool] = None
    flexible_date: Optional[bool] = None
    # Sending null turns the reminder off.
    remind_days: Optional[int] = Field(default=None, ge=1, le=30)
    # Replaces every account. Without it, a new amount follows only when one PiggyBank pays.
    accounts: Optional[List[RecurringAccountInput]] = Field(default=None, min_length=1)

    @model_validator(mode="after")
    def distinct_accounts(self) -> "RecurringRuleUpdate":
        _check_accounts(self.accounts)
        if self.amount is not None and self.balance_percent is not None:
            raise ValueError("Give either amount or balance_percent")
        return self

    _valid_percent = field_validator("balance_percent")(valid_percent)

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value: Optional[float]) -> Optional[float]:
        if value is not None:
            to_minor_units(value)
        return value

    @field_validator("next_run_date", "end_date")
    @classmethod
    def valid_optional_date(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return None
        return _validate_iso_date(value)


class RecurringRunRequest(BaseModel):
    as_of: Optional[str] = None

    @field_validator("as_of")
    @classmethod
    def valid_as_of(cls, value: Optional[str]) -> Optional[str]:
        if value is None or value == "":
            return None
        return _validate_iso_date(value)


class RecurringAccountRead(BaseModel):
    piggy_bank_id: int
    piggy_bank_name: str
    piggy_bank_currency: str
    # In the schedule's currency.
    amount: float
    # Cross-currency only: `amount` in the PiggyBank's currency at today's saved rate.
    estimated_amount: Optional[float] = None


class RecurringRuleRead(BaseModel):
    id: int
    accounts: List[RecurringAccountRead] = []
    # False when a deleted PiggyBank left part of the amount without an account.
    is_covered: bool = True
    # The first account, for clients that show one; null when none is left.
    piggy_bank_id: Optional[int] = None
    piggy_bank_name: Optional[str] = None
    piggy_bank_currency: Optional[str] = None
    # With `balance_percent`, an estimate from today's balance; each run works out its own.
    amount: float
    balance_percent: Optional[float] = None
    # Currency of `amount`; differs from piggy_bank_currency for cross-currency schedules.
    currency: str
    # The first account's estimate (see RecurringAccountRead).
    estimated_amount: Optional[float] = None
    # Effective values: true whenever runs wait in the Pending Cart (always for cross-currency).
    requires_confirmation: bool = False
    flexible_date: bool = False
    remind_days: Optional[int] = None
    type: str
    category: Optional[str] = None
    description: Optional[str] = None
    frequency: str
    interval: int
    start_date: str
    next_run_date: str
    # Day of month that monthly and yearly runs fall on.
    anchor_day: int
    end_date: Optional[str] = None
    status: str
    execution_count: int = 0
    created_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)
