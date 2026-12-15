from datetime import UTC, datetime, timedelta

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from config import ALGO, SECRET_KEY
from database import getDb
from models.user_details import user_details
from models.user_roles import user_roles

router = APIRouter()

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def verifyPassword(plainPassword: str, hashedPassword: str) -> bool:
    return bcrypt.checkpw(plainPassword.encode("utf-8"), hashedPassword.encode("utf-8"))


def generateToken(data: dict) -> str:
    toEncode = data.copy()
    expire = datetime.now(UTC) + timedelta(hours=8)
    toEncode |= {"exp": expire}
    return jwt.encode(toEncode, SECRET_KEY, ALGO)


def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: Session = Depends(getDb),
) -> dict:
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGO])
        username = str(payload.get("sub") or "")
        role_val = str(payload.get("role") or "")
        if not username:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token payload",
            )
        user_row = db.query(user_roles).filter(user_roles.username == username).first()
        if not user_row:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="User account no longer active",
            )
        return {"username": username, "role": user_row.role.value or role_val}
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    except jwt.PyJWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token",
            headers={"WWW-Authenticate": "Bearer"},
        )


def require_role(allowed_roles: list[str]):
    def role_checker(current_user: dict = Depends(get_current_user)) -> dict:
        if current_user.get("role") not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Operation not permitted for this role",
            )
        return current_user

    return role_checker


@router.post("/api/auth/login")
def processLogin(
    formData: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(getDb),
):
    uname = formData.username.strip()
    if not uname or not formData.password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Username and password are required",
        )

    user_role = (
        db.query(user_roles).filter(user_roles.username == uname).first()
    )
    user_info = (
        db.query(user_details)
        .filter(user_details.username == uname)
        .first()
    )

    if (
        not user_role
        or not user_info
        or not verifyPassword(formData.password, str(user_info.password_hash))
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect username or password",
            headers={"WWW-Authenticate": "Bearer"},
        )

    access_token = generateToken(
        data={"sub": user_role.username, "role": user_role.role.value}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer",
        "role": user_role.role.value,
        "username": user_role.username,
        "qualifications": user_info.qualifications,
        "active_hours": user_info.active_hours,
    }


@router.get("/api/auth/me")
def getMe(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(getDb),
):
    user_info = (
        db.query(user_details)
        .filter(user_details.username == current_user["username"])
        .first()
    )
    return {
        "username": current_user["username"],
        "role": current_user["role"],
        "qualifications": user_info.qualifications if user_info else None,
        "active_hours": user_info.active_hours if user_info else None,
    }


@router.post("/api/auth/logout")
def processLogout(current_user: dict = Depends(get_current_user)):
    return {"message": f"User {current_user['username']} logged out successfully"}
