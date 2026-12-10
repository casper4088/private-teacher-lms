from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin


class Lesson(TimestampMixin, Base):
    __tablename__ = "lessons"

    id: Mapped[int] = mapped_column(primary_key=True)
    module_id: Mapped[int] = mapped_column(ForeignKey("modules.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    order_index: Mapped[int] = mapped_column(Integer, default=0)
    # Storage key of the HLS master playlist, e.g. "hls/lesson-5/master.m3u8"
    video_hls_url: Mapped[str | None] = mapped_column(String(512))
    video_source_key: Mapped[str | None] = mapped_column(String(512))
    video_status: Mapped[str] = mapped_column(String(16), default="none")  # none|processing|ready|failed
    video_error: Mapped[str | None] = mapped_column(Text)
    duration_sec: Mapped[int] = mapped_column(Integer, default=0)
    min_watch_percent: Mapped[int] = mapped_column(Integer, default=85)
    is_locked_by_prev: Mapped[bool] = mapped_column(Boolean, default=True)
    # Practical assignment
    has_assignment: Mapped[bool] = mapped_column(Boolean, default=False)
    assignment_task: Mapped[str | None] = mapped_column(Text)
    assignment_due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    module = relationship("Module", back_populates="lessons")
    materials: Mapped[list["LessonMaterial"]] = relationship(back_populates="lesson", cascade="all, delete-orphan")


class LessonMaterial(TimestampMixin, Base):
    __tablename__ = "lesson_materials"

    id: Mapped[int] = mapped_column(primary_key=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    file_url: Mapped[str] = mapped_column(String(512))  # storage key
    file_type: Mapped[str] = mapped_column(String(32))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)

    lesson: Mapped[Lesson] = relationship(back_populates="materials")


class LessonNote(TimestampMixin, Base):
    """Private note of a learner under a lesson."""

    __tablename__ = "lesson_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    position_sec: Mapped[int | None] = mapped_column(Integer)


class LessonComment(TimestampMixin, Base):
    """Public Q&A comment under a lesson."""

    __tablename__ = "lesson_comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("lesson_comments.id", ondelete="CASCADE"))
    text: Mapped[str] = mapped_column(Text)

    user = relationship("User")
