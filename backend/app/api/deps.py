from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Course, Lesson, Module, User, group_courses, group_members
from app.services.learning import get_enrollment


def is_staff_for(user: User | None, course: Course) -> bool:
    if user is None:
        return False
    return user.role == "admin" or (user.role == "trainer" and course.author_id == user.id)


def can_view_course(user: User | None, course: Course) -> bool:
    return course.is_published or is_staff_for(user, course)


def user_has_group_access(db: Session, user: User, course_id: int) -> bool:
    q = (
        select(group_courses.c.course_id)
        .join(group_members, group_members.c.group_id == group_courses.c.group_id)
        .where(group_members.c.user_id == user.id, group_courses.c.course_id == course_id)
    )
    return db.scalar(q) is not None


def can_enroll(db: Session, user: User, course: Course) -> bool:
    if is_staff_for(user, course):
        return True
    if not course.is_published:
        return False
    return course.is_open or user_has_group_access(db, user, course.id)


def get_course_or_404(db: Session, course_id: int) -> Course:
    course = db.get(Course, course_id)
    if course is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Kurs topilmadi")
    return course


def get_lesson_or_404(db: Session, lesson_id: int) -> tuple[Lesson, Module, Course]:
    lesson = db.get(Lesson, lesson_id)
    if lesson is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Dars topilmadi")
    module = db.get(Module, lesson.module_id)
    course = db.get(Course, module.course_id)
    return lesson, module, course


def require_learning_access(db: Session, user: User, course: Course) -> None:
    """Learner must be enrolled (staff of the course always pass)."""
    if is_staff_for(user, course):
        return
    if not course.is_published or get_enrollment(db, user.id, course.id) is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Avval kursga yoziling")


def require_course_editor(user: User, course: Course) -> None:
    if not is_staff_for(user, course):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bu kursni tahrirlash huquqi yo'q")
