from pydantic import BaseModel
from typing import Optional

class Token(BaseModel):
    access_token: str
    token_type: str

class UnlockRequest(BaseModel):
    password: str

class TokenData(BaseModel):
    id: Optional[str] = None
