import json

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth import create_access_token, get_current_user, hash_password_async, verify_password_async
from ..config import get_settings
from ..database import get_db
from ..models import User
from ..rate_limit import rate_limiter
from ..schemas import AuthResponse, LoginRequest, Preferences, SignupRequest, UserOut

router = APIRouter(prefix="/api/auth", tags=["auth"])

# Checked when the email is unknown, so timing does not reveal which emails have accounts
_DUMMY_HASH = "pbkdf2_sha256$260000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA="


def user_out(user: User) -> UserOut:
    return UserOut(id=user.id, email=user.email, name=user.name, role=user.role, prefs=json.loads(user.prefs_json or "{}"))


async def _throttle(request: Request, action: str, who: str, limit: int) -> None:
    ip = request.client.host if request.client else "unknown"
    ok, wait = await rate_limiter.check(f"{action}:{ip}:{who}", limit, get_settings().login_rate_limit_window_seconds)
    if not ok:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, f"Too many attempts. Try again in {wait} seconds.", headers={"Retry-After": str(wait)})


@router.post("/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await _throttle(request, "signup", "", 120)
    taken = HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists.")
    if (await db.execute(select(User.id).where(User.email == payload.email))).scalar_one_or_none():
        raise taken
    # Self-signup always makes a fan. The admin role is never accepted from a request (M1).
    user = User(email=payload.email, name=payload.name, password_hash=await hash_password_async(payload.password), role="fan")
    db.add(user)
    try:
        await db.commit()
    except IntegrityError:  # two signups with one email at the same moment
        await db.rollback()
        raise taken
    return AuthResponse(token=create_access_token(user), user=user_out(user))


@router.post("/login", response_model=AuthResponse)
async def login(payload: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)):
    await _throttle(request, "login", payload.email, get_settings().login_rate_limit_max)
    user = (await db.execute(select(User).where(User.email == payload.email))).scalar_one_or_none()
    ok = await verify_password_async(payload.password, user.password_hash if user else _DUMMY_HASH)
    if not user or not ok or user.is_bot:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password.")
    return AuthResponse(token=create_access_token(user), user=user_out(user))


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.put("/me/preferences", response_model=UserOut)
async def save_preferences(prefs: Preferences, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    user.prefs_json = prefs.model_dump_json()
    await db.commit()
    return user_out(user)
