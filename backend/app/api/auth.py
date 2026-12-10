import secrets

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_user,
    hash_password,
    verify_password,
)
from app.models import Notification, User, UserBadge
from app.schemas import (
    BadgeOut,
    LoginIn,
    NotificationOut,
    ProfileUpdate,
    RefreshIn,
    RegisterIn,
    TelegramAuthIn,
    TokenPair,
    UserOut,
    _normalize_phone,
)
from app.services.cache import rate_limit
from app.services.gamification import BADGES
from app.services.telegram_notify import bot_link, verify_login_widget

router = APIRouter(prefix="/auth", tags=["auth"])
me_router = APIRouter(prefix="/me", tags=["me"])


def _tokens(user: User) -> TokenPair:
    return TokenPair(access_token=create_access_token(user.id, user.role), refresh_token=create_refresh_token(user.id))


def ensure_unique_contacts(db: Session, phone: str | None, email: str | None, exclude_id: int | None = None) -> None:
    for field, value, label in ((User.phone, phone, "telefon raqam"), (User.email, email, "email")):
        if value:
            q = select(User.id).where(field == value)
            if exclude_id:
                q = q.where(User.id != exclude_id)
            if db.scalar(q):
                raise HTTPException(status.HTTP_409_CONFLICT, f"Bu {label} allaqachon ro'yxatdan o'tgan")


@router.post("/register", response_model=TokenPair, status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower() if data.email else None
    ensure_unique_contacts(db, data.phone, email)
    user = User(
        full_name=data.full_name.strip(),
        phone=data.phone,
        email=email,
        password_hash=hash_password(data.password),
        region=data.region,
        school=data.school,
        subject=data.subject,
        role="learner",
    )
    db.add(user)
    db.commit()
    return _tokens(user)


@router.post("/login", response_model=TokenPair, dependencies=[Depends(rate_limit("login", "rate_limit_login"))])
def login(data: LoginIn, db: Session = Depends(get_db)):
    ident = data.login.strip()
    conds = [User.email == ident.lower()]
    try:
        phone = _normalize_phone(ident)
        if phone:
            conds.append(User.phone == phone)
    except ValueError:
        pass
    user = db.scalar(select(User).where(or_(*conds)))
    if user is None or not verify_password(data.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login yoki parol noto'g'ri")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Akkaunt bloklangan")
    return _tokens(user)


@router.post("/refresh", response_model=TokenPair)
def refresh(data: RefreshIn, db: Session = Depends(get_db)):
    payload = decode_token(data.refresh_token, "refresh")
    user = db.get(User, int(payload["sub"]))
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Foydalanuvchi topilmadi")
    return _tokens(user)


@router.post("/telegram", response_model=TokenPair, dependencies=[Depends(rate_limit("login", "rate_limit_login"))])
def telegram_login(data: TelegramAuthIn, db: Session = Depends(get_db)):
    """Sign in with the Telegram Login Widget. New Telegram users get a learner account."""
    if not verify_login_widget(data.model_dump(exclude_none=True)):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Telegram ma'lumotlari tasdiqlanmadi")
    user = db.scalar(select(User).where(User.telegram_id == data.id))
    if user is None:
        name = " ".join(x for x in (data.first_name, data.last_name) if x) or data.username or f"Telegram {data.id}"
        user = User(full_name=name, telegram_id=data.id, role="learner")
        db.add(user)
        db.commit()
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Akkaunt bloklangan")
    return _tokens(user)


@router.get("/me", response_model=UserOut)
def get_me(user: User = Depends(get_current_user)):
    return user


@router.patch("/me", response_model=UserOut)
def update_me(data: ProfileUpdate, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    values = data.model_dump(exclude_unset=True)
    if "email" in values and values["email"]:
        values["email"] = values["email"].lower()
    ensure_unique_contacts(db, values.get("phone"), values.get("email"), exclude_id=user.id)
    password = values.pop("password", None)
    for k, v in values.items():
        setattr(user, k, v)
    if password:
        user.password_hash = hash_password(password)
    db.commit()
    return user


# ---------------------------------------------------------------- /me extras

@me_router.post("/telegram-link")
def telegram_link(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Generates a deep link t.me/<bot>?start=<code>; the bot binds the chat to this account."""
    user.telegram_link_code = secrets.token_urlsafe(16)
    db.commit()
    return {"code": user.telegram_link_code, "url": bot_link(user.telegram_link_code)}


@me_router.delete("/telegram-link")
def telegram_unlink(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    user.telegram_id = None
    user.telegram_link_code = None
    db.commit()
    return {"ok": True}


@me_router.get("/badges", response_model=list[BadgeOut])
def my_badges(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(UserBadge).where(UserBadge.user_id == user.id).order_by(UserBadge.awarded_at))
    return [
        BadgeOut(code=b.code, title=BADGES.get(b.code, (b.code, ""))[0], description=BADGES.get(b.code, ("", ""))[1],
                 awarded_at=b.awarded_at)
        for b in rows
    ]


@me_router.get("/notifications", response_model=list[NotificationOut])
def my_notifications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(
        db.scalars(
            select(Notification).where(Notification.user_id == user.id).order_by(Notification.id.desc()).limit(100)
        )
    )


@me_router.post("/notifications/read-all")
def read_all(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    for n in db.scalars(select(Notification).where(Notification.user_id == user.id, Notification.is_read.is_(False))):
        n.is_read = True
    db.commit()
    return {"ok": True}
