from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models import Certificate, Course, User
from app.schemas import CertificateOut, VerifyOut
from app.services.cert_generator import generate_and_store_pdf, get_cert_settings, verify_url
from app.services.storage import get_storage

router = APIRouter(tags=["certificates"])


def cert_out(c: Certificate) -> CertificateOut:
    return CertificateOut(
        id=c.id, serial_number=c.serial_number, verify_uuid=c.verify_uuid, verify_url=verify_url(c.verify_uuid),
        course_id=c.course_id, course_title=c.course.title, hours_count=c.course.hours_count,
        final_score=c.final_score, issued_at=c.issued_at, pdf_ready=bool(c.pdf_url), status=c.status,
    )


@router.get("/certificates/my", response_model=list[CertificateOut])
def my_certificates(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Certificate).where(Certificate.user_id == user.id).order_by(Certificate.issued_at.desc()))
    return [cert_out(c) for c in rows]


@router.get("/certificates/{cert_id}/download")
def download(cert_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cert = db.get(Certificate, cert_id)
    if cert is None or (cert.user_id != user.id and user.role != "admin"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sertifikat topilmadi")
    if not cert.pdf_url:
        # Worker hasn't produced it yet (or failed): render synchronously as a fallback.
        generate_and_store_pdf(db, cert)
        db.commit()
    url = get_storage().presigned_url(cert.pdf_url, expires_minutes=10, download_name=f"{cert.serial_number}.pdf")
    return {"url": url}


@router.get("/certificates/{cert_id}/file")
def download_redirect(cert_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return RedirectResponse(download(cert_id, user, db)["url"])


@router.get("/verify/{verify_uuid}", response_model=VerifyOut)
def verify(verify_uuid: str, db: Session = Depends(get_db)):
    """Public endpoint (no auth): QR codes on certificates point here through the /verify/{uuid} page."""
    try:
        uid = UUID(verify_uuid)
    except ValueError:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sertifikat topilmadi")
    cert = db.scalar(select(Certificate).where(Certificate.verify_uuid == uid))
    if cert is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Sertifikat topilmadi")
    course: Course = cert.course
    return VerifyOut(
        valid=cert.status == "valid", status=cert.status, serial_number=cert.serial_number,
        full_name=cert.user.full_name, course_title=course.title, hours_count=course.hours_count,
        final_score=cert.final_score, issued_at=cert.issued_at, organization=get_cert_settings(db).organization_name,
    )
