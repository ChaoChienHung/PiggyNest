from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from sqlalchemy.orm import Session
from app.core.config import settings
from app.core.money import from_minor_units
from app.db.session import get_db
from app.domain.balance_share import balance_on, percent_to_micros, share_of_balance
from app.models.piggy_bank import PiggyBank
from app.models.user import User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl=f"{settings.API_V1_PREFIX}/auth/login")

def get_current_user(
    db: Session = Depends(get_db), token: str = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        user_id: str = payload.get("sub")
        if not isinstance(user_id, str) or not user_id.isdecimal():
            raise credentials_exception
    except JWTError:
        raise credentials_exception
    
    user = db.query(User).filter(User.id == int(user_id)).first()
    if user is None or payload.get("ver", 0) != user.token_version:
        raise credentials_exception
    return user

def get_current_active_user(
    current_user: User = Depends(get_current_user),
) -> User:
    if not current_user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    return current_user


def resolve_amount(
    db: Session, bank: PiggyBank, amount: Optional[float], balance_percent: Optional[float], day: Optional[str]
) -> float:
    """The amount to record: as given, or a share of the settled balance at the end of `day`."""
    if balance_percent is None:
        return amount
    balance = balance_on(db, bank.id, day)
    minor = share_of_balance(balance, percent_to_micros(balance_percent))
    if minor == 0:
        raise HTTPException(
            status_code=400,
            detail=(
                f"{abs(balance_percent):g}% of {bank.name}'s balance "
                f"({from_minor_units(balance):.2f} {bank.currency}) leaves nothing to record"
            ),
        )
    return from_minor_units(minor)
