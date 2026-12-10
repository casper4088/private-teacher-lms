from datetime import datetime

from sqlalchemy import JSON, Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin, utcnow


class QuestionType:
    SINGLE = "single"
    MULTIPLE = "multiple"
    MATCHING = "matching"
    ALL = (SINGLE, MULTIPLE, MATCHING)


class Quiz(TimestampMixin, Base):
    __tablename__ = "quizzes"

    id: Mapped[int] = mapped_column(primary_key=True)
    course_id: Mapped[int] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    module_id: Mapped[int | None] = mapped_column(ForeignKey("modules.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255))
    is_final: Mapped[bool] = mapped_column(Boolean, default=False)
    time_limit_min: Mapped[int | None] = mapped_column(Integer)
    pass_score: Mapped[int] = mapped_column(Integer, default=70)
    max_attempts: Mapped[int | None] = mapped_column(Integer, default=3)
    questions_per_attempt: Mapped[int | None] = mapped_column(Integer)  # random subset from the bank
    show_answers: Mapped[bool] = mapped_column(Boolean, default=False)  # trainer allows showing mistakes

    questions: Mapped[list["Question"]] = relationship(back_populates="quiz", cascade="all, delete-orphan")


class Question(Base):
    __tablename__ = "questions"

    id: Mapped[int] = mapped_column(primary_key=True)
    quiz_id: Mapped[int] = mapped_column(ForeignKey("quizzes.id", ondelete="CASCADE"), index=True)
    text: Mapped[str] = mapped_column(Text)
    question_type: Mapped[str] = mapped_column(String(16), default=QuestionType.SINGLE)
    # single/multiple: [{"id": "a", "text": "..."}]
    # matching: {"left": [{"id","text"}], "right": [{"id","text"}]}
    options_json: Mapped[list | dict] = mapped_column(JSON)
    # single: "a"; multiple: ["a","c"]; matching: {"l1": "r2", ...}
    correct_answer_json: Mapped[str | list | dict] = mapped_column(JSON)
    points: Mapped[int] = mapped_column(Integer, default=1)

    quiz: Mapped[Quiz] = relationship(back_populates="questions")


class QuizAttempt(Base):
    __tablename__ = "quiz_attempts"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    quiz_id: Mapped[int] = mapped_column(ForeignKey("quizzes.id", ondelete="CASCADE"), index=True)
    score_percent: Mapped[float | None] = mapped_column(Float)
    passed: Mapped[bool] = mapped_column(Boolean, default=False)
    answers_json: Mapped[dict | None] = mapped_column(JSON)
    # The shuffled layout served to this attempt: [{"question_id", "option_order"/"left_order"/"right_order"}]
    layout_json: Mapped[list] = mapped_column(JSON, default=list)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    deadline_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    auto_finished: Mapped[bool] = mapped_column(Boolean, default=False)


class Assignment(TimestampMixin, Base):
    __tablename__ = "assignments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    lesson_id: Mapped[int] = mapped_column(ForeignKey("lessons.id", ondelete="CASCADE"), index=True)
    file_url: Mapped[str] = mapped_column(String(512))
    file_name: Mapped[str] = mapped_column(String(255), default="")
    comment: Mapped[str | None] = mapped_column(Text)
    grade: Mapped[int | None] = mapped_column(Integer)  # 0..100
    feedback: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="submitted")  # submitted|graded|returned
    reviewer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    user = relationship("User", foreign_keys=[user_id])
    lesson = relationship("Lesson")
