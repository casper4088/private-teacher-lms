from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Certificate, User
from app.services import gamification
from app.services.cert_generator import try_issue_certificate


def issue_if_eligible(db: Session, user: User, course_id: int) -> Certificate | None:
    """Called after a lesson completes or a quiz is passed. Issues the certificate and queues its PDF."""
    existed = db.scalar(select(Certificate.id).where(Certificate.user_id == user.id, Certificate.course_id == course_id))
    cert = try_issue_certificate(db, user.id, course_id)
    if cert is not None and existed is None:
        gamification.on_certificate(db, user)
        from app.tasks.celery_worker import enqueue_after_commit, generate_certificate_task

        enqueue_after_commit(db, generate_certificate_task, cert.id)
    return cert
