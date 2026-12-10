"""Certificate issuing (serial from a PostgreSQL SEQUENCE) and PDF rendering (WeasyPrint + qrcode)."""

from __future__ import annotations

import base64
import io
import uuid
from datetime import datetime
from pathlib import Path

import qrcode
from jinja2 import Environment, FileSystemLoader, select_autoescape
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import utcnow
from app.models import Certificate, CertificateSettings, Course, User, certificate_serial_seq
from app.services.learning import compute_course_state, get_enrollment, load_course_tree

TEMPLATES_DIR = Path(__file__).resolve().parents[2] / "templates"
_env = Environment(loader=FileSystemLoader(TEMPLATES_DIR), autoescape=select_autoescape(["html"]))

UZ_MONTHS = [
    "yanvar", "fevral", "mart", "aprel", "may", "iyun",
    "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
]


def format_serial(prefix: str, year: int, number: int) -> str:
    return f"{prefix}-{year}-{number:05d}"


def verify_url(verify_uuid: uuid.UUID | str) -> str:
    return f"{settings.public_site_url.rstrip('/')}/verify/{verify_uuid}"


def get_cert_settings(db: Session) -> CertificateSettings:
    cs = db.get(CertificateSettings, 1)
    if cs is None:
        cs = CertificateSettings(id=1, serial_prefix=settings.certificate_prefix)
        db.add(cs)
        db.flush()
    return cs


def try_issue_certificate(db: Session, user_id: int, course_id: int) -> Certificate | None:
    """Issue a certificate if the learner completed all lessons and passed the final quiz.

    Idempotent: returns the existing certificate if one was already issued. The caller commits.
    """
    existing = db.scalar(select(Certificate).where(Certificate.user_id == user_id, Certificate.course_id == course_id))
    if existing:
        return existing
    course = load_course_tree(db, course_id)
    if course is None:
        return None
    state = compute_course_state(db, course, user_id)
    if not state.lessons or not state.all_lessons_completed or not state.final_passed:
        return None
    if any(not q.passed for v in state.module_quizzes.values() for q in v):
        return None

    final_score = round(
        sum(q.best_score or 0 for q in state.final_quizzes) / max(1, len(state.final_quizzes)), 2
    )
    cs = get_cert_settings(db)
    number = db.execute(certificate_serial_seq.next_value()).scalar_one()
    issued = utcnow()
    cert = Certificate(
        serial_number=format_serial(cs.serial_prefix, issued.year, number),
        verify_uuid=uuid.uuid4(),
        user_id=user_id,
        course_id=course_id,
        final_score=final_score,
        issued_at=issued,
    )
    try:
        with db.begin_nested():
            db.add(cert)
            db.flush()
    except IntegrityError:  # a concurrent request issued it first
        return db.scalar(select(Certificate).where(Certificate.user_id == user_id, Certificate.course_id == course_id))

    enrollment = get_enrollment(db, user_id, course_id)
    if enrollment and enrollment.completed_at is None:
        enrollment.completed_at = issued
    return cert


def qr_png_data_uri(data: str) -> str:
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=10, border=1)
    qr.add_data(data)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#0f172a", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def _image_data_uri(key: str | None) -> str | None:
    if not key:
        return None
    from app.services.storage import get_storage

    try:
        data = get_storage().get_bytes(key)
    except Exception:
        return None
    mime = "image/png" if key.lower().endswith(".png") else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(data).decode()


def format_date_uz(dt: datetime) -> str:
    return f"{dt.day}-{UZ_MONTHS[dt.month - 1]} {dt.year}-yil"


def render_certificate_html(cert: Certificate, user: User, course: Course, cs: CertificateSettings) -> str:
    template = _env.get_template("certificate.html")
    return template.render(
        full_name=user.full_name,
        course_title=course.title,
        hours=course.hours_count,
        final_score=cert.final_score,
        serial=cert.serial_number,
        issued_date=format_date_uz(cert.issued_at),
        qr=qr_png_data_uri(verify_url(cert.verify_uuid)),
        verify_url=verify_url(cert.verify_uuid),
        org=cs.organization_name,
        signer_name=cs.signer_name,
        signer_title=cs.signer_title,
        signature=_image_data_uri(cs.signature_key),
        seal=_image_data_uri(cs.seal_key),
        extra_text=cs.extra_text,
    )


def render_certificate_pdf(db: Session, cert: Certificate) -> bytes:
    from weasyprint import HTML

    user = db.get(User, cert.user_id)
    course = db.get(Course, cert.course_id)
    html = render_certificate_html(cert, user, course, get_cert_settings(db))
    return HTML(string=html, base_url=str(TEMPLATES_DIR)).write_pdf()


def generate_and_store_pdf(db: Session, cert: Certificate) -> str:
    from app.services.storage import get_storage

    pdf = render_certificate_pdf(db, cert)
    key = f"certificates/{cert.serial_number}.pdf"
    get_storage().put_bytes(key, pdf, "application/pdf")
    cert.pdf_url = key
    return key
