"""Celery app and background tasks: HLS transcoding, certificate PDFs, Telegram messages.

Run:  celery -A app.tasks.celery_worker worker -l info
"""

from __future__ import annotations

import logging

from celery import Celery
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal

log = logging.getLogger(__name__)

celery_app = Celery("lms", broker=settings.celery_broker_url or settings.redis_url, backend=None)
celery_app.conf.update(
    task_always_eager=settings.celery_eager,
    task_eager_propagates=False,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
    task_routes={"lms.transcode_video": {"queue": "video"}},
    task_default_queue="default",
)


def enqueue_after_commit(db: Session, task, *args) -> None:
    """Dispatch a task only once the current transaction commits (so the worker sees the rows)."""

    @event.listens_for(db, "after_commit", once=True)
    def _dispatch(session):  # noqa: ARG001
        try:
            task.delay(*args)
        except Exception:
            log.exception("Failed to enqueue %s", task.name)


@celery_app.task(name="lms.transcode_video", bind=True, max_retries=1)
def transcode_video_task(self, lesson_id: int) -> str:
    from app.models import Lesson
    from app.services.video_hls import process_lesson_video

    with SessionLocal() as db:
        lesson = db.get(Lesson, lesson_id)
        if lesson is None or not lesson.video_source_key:
            return "missing"
        lesson.video_status = "processing"
        lesson.video_error = None
        db.commit()
        try:
            master_key, duration = process_lesson_video(lesson.video_source_key, lesson.id)
        except Exception as exc:  # keep the error visible to the trainer
            log.exception("Transcode failed for lesson %s", lesson_id)
            lesson.video_status = "failed"
            lesson.video_error = str(exc)[:2000]
            db.commit()
            return "failed"
        lesson.video_hls_url = master_key
        lesson.duration_sec = duration
        lesson.video_status = "ready"
        db.commit()
        return "ready"


@celery_app.task(name="lms.generate_certificate", bind=True, max_retries=3, default_retry_delay=30)
def generate_certificate_task(self, certificate_id: int) -> str | None:
    from app.models import Certificate, Course, User
    from app.services.cert_generator import generate_and_store_pdf, verify_url
    from app.services.notify import notify

    with SessionLocal() as db:
        cert = db.get(Certificate, certificate_id)
        if cert is None:
            return None
        try:
            key = generate_and_store_pdf(db, cert)
        except Exception as exc:
            log.exception("Certificate PDF failed")
            raise self.retry(exc=exc)
        user = db.get(User, cert.user_id)
        course = db.get(Course, cert.course_id)
        notify(
            db, user, "Sertifikatingiz tayyor! 🎓",
            f"«{course.title}» kursi bo'yicha {cert.serial_number} raqamli sertifikat berildi.\nTekshirish: {verify_url(cert.verify_uuid)}",
            "/certificates",
        )
        db.commit()
        return key


@celery_app.task(name="lms.send_telegram", max_retries=2)
def send_telegram_task(chat_id: int, text: str) -> bool:
    from app.services.telegram_notify import send_message

    return send_message(chat_id, text)
