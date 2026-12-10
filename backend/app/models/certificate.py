import uuid
from datetime import datetime

from sqlalchemy import DateTime, Float, ForeignKey, Integer, Sequence, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, utcnow

# CREATE SEQUENCE certificate_serial_seq START 1;  -- guarantees unique, ordered serials under concurrency
certificate_serial_seq = Sequence("certificate_serial_seq", start=1, metadata=Base.metadata)


class Certificate(Base):
    __tablename__ = "certificates"
    __table_args__ = (UniqueConstraint("user_id", "course_id"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    serial_number: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    verify_uuid: Mapped[uuid.UUID] = mapped_column(Uuid, unique=True, index=True, default=uuid.uuid4)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    final_score: Mapped[float] = mapped_column(Float, default=0)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    pdf_url: Mapped[str | None] = mapped_column(String(512))  # storage key
    status: Mapped[str] = mapped_column(String(16), default="valid")  # valid|revoked

    user = relationship("User")
    course = relationship("Course")


class CertificateSettings(Base):
    """Singleton row (id=1) with template requisites configured by admins."""

    __tablename__ = "certificate_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    serial_prefix: Mapped[str] = mapped_column(String(16), default="PKM")
    organization_name: Mapped[str] = mapped_column(String(255), default="Pedagogik kadrlar malakasini oshirish markazi")
    signer_name: Mapped[str] = mapped_column(String(255), default="")
    signer_title: Mapped[str] = mapped_column(String(255), default="Direktor")
    signature_key: Mapped[str | None] = mapped_column(String(512))  # storage key of signature image
    seal_key: Mapped[str | None] = mapped_column(String(512))  # storage key of seal image
    extra_text: Mapped[str | None] = mapped_column(Text)
