"""In-app notifications, mirrored to Telegram through Celery when the user linked their account."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import Notification, User


def notify(db: Session, user: User, title: str, body: str = "", link: str | None = None) -> Notification:
    n = Notification(user_id=user.id, title=title, body=body, link=link)
    db.add(n)
    db.flush()
    if user.telegram_id:
        from app.tasks.celery_worker import send_telegram_task, enqueue_after_commit

        text = f"<b>{title}</b>\n{body}".strip()
        enqueue_after_commit(db, send_telegram_task, user.telegram_id, text)
    return n
