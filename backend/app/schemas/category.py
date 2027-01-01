from datetime import datetime
from typing import Optional

from pydantic import BaseModel, ConfigDict

class CategoryBase(BaseModel):
    name: str

class CategoryCreate(CategoryBase):
    counts_in_totals: bool = True

class CategoryUpdate(BaseModel):
    """Omitted fields keep their value; ``name`` is accepted from older clients and ignored."""
    name: Optional[str] = None
    new_name: Optional[str] = None
    counts_in_totals: Optional[bool] = None

class CategoryRead(CategoryBase):
    id: int
    user_id: int
    counts_in_totals: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)
