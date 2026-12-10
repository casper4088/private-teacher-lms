from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import can_enroll, can_view_course, get_course_or_404, is_staff_for
from app.core.config import settings
from app.core.database import get_db, utcnow
from app.core.security import get_current_user, get_optional_user
from app.models import Assignment, Certificate, Course, Enrollment, Lesson, Module, User
from app.schemas import CourseCard, CourseDetail, LessonBrief, ModuleOut, QuizBrief
from app.services.cache import cache_get, cache_set, cache_version
from app.services.learning import CourseState, compute_course_state, get_enrollment, load_course_tree

router = APIRouter(tags=["courses"])


def _quiz_brief(qs) -> QuizBrief:
    q = qs.quiz
    return QuizBrief(
        id=q.id, title=q.title, is_final=q.is_final, locked=qs.locked, passed=qs.passed, best_score=qs.best_score,
        attempts_used=qs.attempts_used, max_attempts=q.max_attempts, time_limit_min=q.time_limit_min,
        pass_score=q.pass_score, questions_count=q.questions_per_attempt or len(q.questions),
    )


def course_card(course: Course, lessons_count: int, enrolled: bool = False, percent: float | None = None) -> CourseCard:
    return CourseCard(
        id=course.id, title=course.title, slug=course.slug, description=course.description,
        thumbnail_url=course.thumbnail_url, hours_count=course.hours_count, pass_score=course.pass_score,
        is_published=course.is_published, is_open=course.is_open, sequential=course.sequential,
        author_name=course.author.full_name if course.author else None, lessons_count=lessons_count,
        enrolled=enrolled, progress_percent=percent,
    )


def build_detail(db: Session, state: CourseState, user: User | None, enrolled: bool) -> CourseDetail:
    course = state.course
    card = course_card(course, state.lessons_total, enrolled, state.percent if enrolled else None)
    modules = []
    for m in course.modules:
        lessons = [
            LessonBrief(
                id=s.lesson.id, title=s.lesson.title, order_index=s.lesson.order_index,
                duration_sec=s.lesson.duration_sec, locked=s.locked and not is_staff_for(user, course),
                completed=s.completed, watch_percent=s.watch_percent, has_assignment=s.lesson.has_assignment,
                video_status=s.lesson.video_status,
            )
            for s in state.lessons if s.module.id == m.id
        ]
        modules.append(ModuleOut(id=m.id, title=m.title, order_index=m.order_index, lessons=lessons,
                                 quizzes=[_quiz_brief(q) for q in state.module_quizzes.get(m.id, [])]))
    next_lesson = next((s.lesson.id for s in state.lessons if not s.completed and not s.locked), None)
    cert_id = None
    if user:
        cert_id = db.scalar(select(Certificate.id).where(Certificate.user_id == user.id, Certificate.course_id == course.id))
    return CourseDetail(
        **card.model_dump(), modules=modules, final_quizzes=[_quiz_brief(q) for q in state.final_quizzes],
        lessons_completed=state.lessons_completed, next_lesson_id=next_lesson, certificate_id=cert_id,
    )


@router.get("/courses", response_model=list[CourseCard])
def list_courses(
    q: str | None = Query(default=None, description="Qidiruv"),
    limit: int = Query(default=50, le=200),
    offset: int = 0,
    user: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
):
    cache_key = f"catalog:v{cache_version('catalog')}:{q or ''}:{limit}:{offset}"
    cached = cache_get(cache_key)
    if cached is None:
        stmt = select(Course).where(Course.is_published.is_(True))
        if q:
            like = f"%{q.strip()}%"
            stmt = stmt.where(or_(Course.title.ilike(like), Course.description.ilike(like)))
        courses = list(db.scalars(stmt.order_by(Course.id.desc()).limit(limit).offset(offset)))
        counts = dict(
            db.execute(
                select(Module.course_id, func.count(Lesson.id))
                .join(Lesson, Lesson.module_id == Module.id)
                .where(Module.course_id.in_([c.id for c in courses] or [0]))
                .group_by(Module.course_id)
            ).all()
        )
        cached = [course_card(c, counts.get(c.id, 0)).model_dump() for c in courses]
        cache_set(cache_key, cached, settings.catalog_cache_seconds)
    cards = [CourseCard(**c) for c in cached]
    if user:
        enrolled = set(db.scalars(select(Enrollment.course_id).where(Enrollment.user_id == user.id)))
        for c in cards:
            c.enrolled = c.id in enrolled
    return cards


@router.get("/courses/{slug}", response_model=CourseDetail)
def course_detail(slug: str, user: User | None = Depends(get_optional_user), db: Session = Depends(get_db)):
    course_id = db.scalar(select(Course.id).where(Course.slug == slug))
    if course_id is None and slug.isdigit():
        course_id = int(slug)
    course = load_course_tree(db, course_id) if course_id else None
    if course is None or not can_view_course(user, course):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Kurs topilmadi")
    enrolled = bool(user and get_enrollment(db, user.id, course.id))
    state = compute_course_state(db, course, user.id if user else None)
    return build_detail(db, state, user, enrolled)


@router.post("/courses/{course_id}/enroll", response_model=CourseCard)
def enroll(course_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    course = get_course_or_404(db, course_id)
    if not can_enroll(db, user, course):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Bu kurs sizga biriktirilmagan")
    if get_enrollment(db, user.id, course.id) is None:
        db.add(Enrollment(user_id=user.id, course_id=course.id))
        db.commit()
    tree = load_course_tree(db, course.id)
    lessons = sum(len(m.lessons) for m in tree.modules)
    return course_card(tree, lessons, True, 0.0)


@router.get("/me/courses", response_model=list[CourseCard])
def my_courses(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    out = []
    for e in db.scalars(select(Enrollment).where(Enrollment.user_id == user.id).order_by(Enrollment.enrolled_at.desc())):
        tree = load_course_tree(db, e.course_id)
        state = compute_course_state(db, tree, user.id)
        out.append(course_card(tree, state.lessons_total, True, state.percent))
    return out


@router.get("/me/dashboard")
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    in_progress, completed = [], []
    total_units, done_units = 0, 0
    continue_item = None
    last_seen = None
    deadlines = []
    for e in db.scalars(select(Enrollment).where(Enrollment.user_id == user.id)):
        tree = load_course_tree(db, e.course_id)
        if tree is None:
            continue
        state = compute_course_state(db, tree, user.id)
        card = course_card(tree, state.lessons_total, True, state.percent).model_dump()
        total_units += 100
        done_units += state.percent
        has_cert = db.scalar(select(Certificate.id).where(Certificate.user_id == user.id, Certificate.course_id == tree.id))
        (completed if has_cert else in_progress).append(card)

        # "Davom ettirish": most recently watched unfinished lesson
        from app.models import LessonProgress

        ids = [s.lesson.id for s in state.lessons]
        if ids:
            p = db.scalar(
                select(LessonProgress).where(LessonProgress.user_id == user.id, LessonProgress.lesson_id.in_(ids))
                .order_by(LessonProgress.updated_at.desc().nulls_last()).limit(1)
            )
            target = None
            if p is not None:
                s = state.lesson_state(p.lesson_id)
                if s and not s.completed:
                    target = s
            if target is None and not has_cert:
                target = next((s for s in state.lessons if not s.completed and not s.locked), None)
            ts = p.updated_at if p is not None and p.updated_at else e.enrolled_at
            if target and (last_seen is None or ts > last_seen):
                last_seen = ts
                continue_item = {
                    "course_slug": tree.slug, "course_title": tree.title, "lesson_id": target.lesson.id,
                    "lesson_title": target.lesson.title, "position_sec": target.last_position_sec,
                    "watch_percent": target.watch_percent,
                }

        # upcoming assignment deadlines
        soon = utcnow() + timedelta(days=30)
        for s in state.lessons:
            l = s.lesson
            if l.has_assignment and l.assignment_due_at and l.assignment_due_at <= soon:
                submitted = db.scalar(select(Assignment.id).where(Assignment.user_id == user.id, Assignment.lesson_id == l.id))
                if not submitted:
                    deadlines.append({"lesson_id": l.id, "lesson_title": l.title, "course_title": tree.title,
                                      "course_slug": tree.slug, "due_at": l.assignment_due_at})
    deadlines.sort(key=lambda d: d["due_at"])
    return {
        "user": {"full_name": user.full_name, "points": user.points},
        "overall_percent": round(done_units / total_units * 100, 1) if total_units else 0,
        "in_progress": in_progress,
        "completed": completed,
        "continue": continue_item,
        "deadlines": deadlines[:10],
        "certificates_count": db.scalar(select(func.count()).select_from(Certificate).where(Certificate.user_id == user.id)),
    }
