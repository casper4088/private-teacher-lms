"""Points and badges."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Certificate, LessonProgress, User, UserBadge

POINTS_LESSON = 10
POINTS_QUIZ_PASS = 20
POINTS_PERFECT_QUIZ = 10
POINTS_CERTIFICATE = 50

BADGES = {
    "first_lesson": ("Birinchi qadam", "Birinchi darsni yakunladingiz"),
    "ten_lessons": ("Faol tinglovchi", "10 ta darsni yakunladingiz"),
    "perfect_quiz": ("A'lochi", "Testdan 100% ball oldingiz"),
    "first_certificate": ("Sertifikat egasi", "Birinchi sertifikatni oldingiz"),
    "three_certificates": ("Malakali pedagog", "3 ta kursni tamomladingiz"),
}


def _award(db: Session, user: User, code: str) -> bool:
    if db.scalar(select(UserBadge).where(UserBadge.user_id == user.id, UserBadge.code == code)):
        return False
    db.add(UserBadge(user_id=user.id, code=code))
    return True


def on_lesson_completed(db: Session, user: User) -> None:
    user.points += POINTS_LESSON
    done = db.scalar(
        select(func.count()).select_from(LessonProgress).where(LessonProgress.user_id == user.id, LessonProgress.is_completed)
    )
    if done >= 1:
        _award(db, user, "first_lesson")
    if done >= 10:
        _award(db, user, "ten_lessons")


def on_quiz_passed(db: Session, user: User, score: float, first_pass: bool) -> None:
    if first_pass:
        user.points += POINTS_QUIZ_PASS
        if score >= 100:
            user.points += POINTS_PERFECT_QUIZ
    if score >= 100:
        _award(db, user, "perfect_quiz")


def on_certificate(db: Session, user: User) -> None:
    user.points += POINTS_CERTIFICATE
    n = db.scalar(select(func.count()).select_from(Certificate).where(Certificate.user_id == user.id))
    if n >= 1:
        _award(db, user, "first_certificate")
    if n >= 3:
        _award(db, user, "three_certificates")
