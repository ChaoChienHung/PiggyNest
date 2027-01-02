from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from datetime import date as _date, datetime
from typing import List, Optional, Literal
from app.core.money import to_minor_units
from app.domain.balance_share import percent_to_micros

EntryType = Literal['expense', 'income', 'withdrawal', 'deposit', 'transfer_out', 'transfer_in']


def _validate_iso_date_optional(value: Optional[str]) -> Optional[str]:
    if value is None or value == "":
        return None
    _date.fromisoformat(value[:10])
    return value[:10]


def check_one_size(amount: Optional[float], balance_percent: Optional[float]) -> None:
    if (amount is None) == (balance_percent is None):
        raise ValueError("Give either amount or balance_percent")


def valid_percent(value: Optional[float]) -> Optional[float]:
    if value is not None:
        percent_to_micros(value)
    return value


class TransactionCreate(BaseModel):
    """
    Schema for validating incoming data when creating a generic transaction.
    """
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    # Signed share of the PiggyBank's settled balance at the end of the entry's date, instead of `amount`.
    balance_percent: Optional[float] = Field(default=None, allow_inf_nan=False)
    type: EntryType = 'expense'
    category: Optional[str] = None
    description: Optional[str] = None
    date: Optional[datetime] = None

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value):
        if value is not None:
            to_minor_units(value)
        return value

    _valid_percent = field_validator("balance_percent")(valid_percent)

    @model_validator(mode="after")
    def one_size(self):
        check_one_size(self.amount, self.balance_percent)
        return self

class TransactionRead(BaseModel):
    """
    Schema for serializing a Transaction record back to the client.
    """
    id: int
    transaction_id: str
    piggy_bank_id: int
    amount: float = Field(allow_inf_nan=False)
    type: str
    category: Optional[str]
    description: Optional[str]
    date: datetime
    created_at: datetime
    recurring_rule_id: Optional[int] = None
    # Cross-currency entries only: what was charged in the foreign currency. `amount` is the
    # confirmed PiggyBank-currency amount; the implied rate is amount / original_amount.
    original_amount: Optional[float] = None
    original_currency: Optional[str] = None
    # False when the entry's category is left out of income and spending; balances still include it.
    counts_in_totals: bool = True

    model_config = ConfigDict(from_attributes=True)

class TransferCreate(BaseModel):
    """
    Schema for validating incoming data when transferring funds between two PiggyBanks.
    """
    source_piggy_bank_id: int
    target_piggy_bank_id: int
    amount: Optional[float] = Field(default=None, gt=0, allow_inf_nan=False)
    # Share of the source PiggyBank's settled balance at the end of the date, instead of `amount`.
    balance_percent: Optional[float] = Field(default=None, gt=0, allow_inf_nan=False)
    received_amount: Optional[float] = Field(default=None, gt=0, allow_inf_nan=False)
    description: Optional[str] = "Transfer"
    date: Optional[datetime] = None

    @field_validator("amount", "received_amount")
    @classmethod
    def valid_amount(cls, value):
        if value is not None:
            to_minor_units(value)
        return value

    _valid_percent = field_validator("balance_percent")(valid_percent)

    @model_validator(mode="after")
    def one_size(self):
        check_one_size(self.amount, self.balance_percent)
        return self

class TransactionUpdate(BaseModel):
    """
    Schema for validating incoming data when updating a transaction.
    """
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    counterpart_amount: Optional[float] = Field(default=None, gt=0, allow_inf_nan=False)
    type: Optional[EntryType] = None
    category: Optional[str] = None
    description: Optional[str] = None
    date: Optional[datetime] = None

    @field_validator("amount", "counterpart_amount")
    @classmethod
    def valid_amount(cls, value):
        if value is not None:
            to_minor_units(value)
        return value


class BulkCategoryUpdateRequest(BaseModel):
    """Schema for updating the category of multiple transactions at once."""
    transaction_ids: List[int] = Field(min_length=1)
    category: Optional[str] = None


class BulkDeleteRequest(BaseModel):
    """Schema for deleting multiple transactions at once."""
    transaction_ids: List[int] = Field(min_length=1)


class TransactionConvertToPending(BaseModel):
    """Schema for moving a settled single transaction into the Pending Cart."""
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    type: Optional[EntryType] = None
    category: Optional[str] = None
    description: Optional[str] = None
    expected_date: Optional[str] = None

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value: Optional[float]) -> Optional[float]:
        if value is not None:
            to_minor_units(value)
        return value

    @field_validator("expected_date")
    @classmethod
    def valid_expected_date(cls, value: Optional[str]) -> Optional[str]:
        return _validate_iso_date_optional(value)


class TransactionConvertToRecurring(BaseModel):
    """Schema for converting a settled single transaction into a recurring schedule."""
    amount: Optional[float] = Field(default=None, allow_inf_nan=False)
    type: Optional[EntryType] = None
    category: Optional[str] = None
    description: Optional[str] = None
    date: Optional[datetime] = None
    frequency: Literal["daily", "weekly", "monthly", "yearly"] = "monthly"
    interval: int = Field(default=1, ge=1, le=365)
    end_date: Optional[str] = None
    remind_days: Optional[int] = Field(default=None, ge=1, le=30)

    @field_validator("amount")
    @classmethod
    def valid_amount(cls, value: Optional[float]) -> Optional[float]:
        if value is not None:
            to_minor_units(value)
        return value

    @field_validator("end_date")
    @classmethod
    def valid_end_date(cls, value: Optional[str]) -> Optional[str]:
        return _validate_iso_date_optional(value)
