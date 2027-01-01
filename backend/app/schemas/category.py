from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict, field_validator

def clean_name(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    name = value.strip()
    if not name or len(name) > 100:
        raise ValueError("Category name must be 1-100 characters")
    return name


class CategoryBase(BaseModel):
    name: str

class CategoryCreate(CategoryBase):
    counts_in_totals: bool = True

    _clean = field_validator("name")(clean_name)

class CategoryUpdate(BaseModel):
    """Omitted fields keep their value; ``name`` is accepted from older clients and ignored."""
    name: Optional[str] = None
    new_name: Optional[str] = None
    counts_in_totals: Optional[bool] = None

    _clean = field_validator("new_name")(clean_name)


class CategoryUsage(BaseModel):
    """How many of the user's items use a category."""
    transactions: int
    pending: int
    recurring: int
    plans: int

class CategoryRead(CategoryBase):
    id: int
    user_id: int
    counts_in_totals: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
