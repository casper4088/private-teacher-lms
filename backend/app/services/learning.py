"""Core learning rules: anti-skip watch tracking, sequential (drip) locking, course progress."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.database import utcnow
from app.models import Course, Enrollment, Lesson, LessonProgress, Module, Quiz, QuizAttempt

# The player may legitimately run at up to 2.0x.
MAX_PLAYBACK_RATE = 2.0
TOLERANCE_SEC = 3.0


def now() -> datetime:  # indirection so tests can control the clock
    return utcnow()


# --------------------------------------------------------------------------- intervals

def merge_ranges(ranges: list[list[float]]) -> list[list[float]]:
    out: list[list[float]] = []
    for s, e in sorted((float(a), float(b)) for a, b in ranges if b > a):
        if out and s <= out[-1][1] + 0.5:
            out[-1][1] = max(out[-1][1], e)
        else:
            out.append([s, e])
    return [[round(s, 2), round(e, 2)] for s, e in out]


def ranges_length(ranges: list[list[float]]) -> float:
    return sum(e - s for s, e in ranges)


def max_claim_seconds(last_heartbeat_at: datetime | None, current: datetime) -> float:
    """How many seconds of video a single heartbeat may claim as really watched."""
    per_beat_cap = settings.heartbeat_interval_sec * MAX_PLAYBACK_RATE * 1.5
    if last_heartbeat_at is None:
        return per_beat_cap
    elapsed = max(0.0, (current - last_heartbeat_at).total_seconds())
    return min(per_beat_cap, elapsed * MAX_PLAYBACK_RATE + TOLERANCE_SEC)


@dataclass
class HeartbeatResult:
    progress: LessonProgress
    just_completed: bool
    accepted_seconds: float


def apply_heartbeat(
    db: Session, user_id: int, lesson: Lesson, start_sec: float, end_sec: float, position_sec: float
) -> HeartbeatResult:
    prog = get_or_create_progress(db, user_id, lesson.id)
    current = now()
    duration = float(lesson.duration_sec or 0)
    start = max(0.0, float(start_sec))
    end = max(start, float(end_sec))
    if duration > 0:
        start, end = min(start, duration), min(end, duration)

    allowed = max_claim_seconds(prog.last_heartbeat_at, current)
    accepted = min(end - start, allowed)
    if accepted > 0:
        prog.watched_ranges = merge_ranges(list(prog.watched_ranges or []) + [[start, start + accepted]])

    prog.watched_seconds = int(round(ranges_length(prog.watched_ranges or [])))
    prog.watch_percent = round(min(100.0, prog.watched_seconds / duration * 100), 2) if duration > 0 else 0.0
    prog.last_position_sec = int(max(0.0, min(position_sec, duration) if duration else position_sec))
    prog.last_heartbeat_at = current
    prog.updated_at = current

    just_completed = False
    if not prog.is_completed and duration > 0 and prog.watch_percent >= (lesson.min_watch_percent or 85):
        prog.is_completed = True
        prog.completed_at = current
        just_completed = True
    return HeartbeatResult(prog, just_completed, max(0.0, accepted))


def get_or_create_progress(db: Session, user_id: int, lesson_id: int) -> LessonProgress:
    prog = db.scalar(select(LessonProgress).where(LessonProgress.user_id == user_id, LessonProgress.lesson_id == lesson_id))
    if prog is None:
        prog = LessonProgress(user_id=user_id, lesson_id=lesson_id, watched_ranges=[], watched_seconds=0, watch_percent=0)
        db.add(prog)
        db.flush()
    return prog


# --------------------------------------------------------------------------- course state

@dataclass
class LessonState:
    lesson: Lesson
    module: Module
    locked: bool
    completed: bool
    watch_percent: float
    last_position_sec: int


@dataclass
class QuizState:
    quiz: Quiz
    locked: bool
    passed: bool
    best_score: float | None
    attempts_used: int


@dataclass
class CourseState:
    course: Course
    lessons: list[LessonState] = field(default_factory=list)
    module_quizzes: dict[int, list[QuizState]] = field(default_factory=dict)
    final_quizzes: list[QuizState] = field(default_factory=list)

    @property
    def lessons_total(self) -> int:
        return len(self.lessons)

    @property
    def lessons_completed(self) -> int:
        return sum(1 for s in self.lessons if s.completed)

    @property
    def percent(self) -> float:
        units = self.lessons_total + sum(len(v) for v in self.module_quizzes.values()) + len(self.final_quizzes)
        if units == 0:
            return 0.0
        done = self.lessons_completed + sum(1 for v in self.module_quizzes.values() for q in v if q.passed)
        done += sum(1 for q in self.final_quizzes if q.passed)
        return round(done / units * 100, 1)

    @property
    def all_lessons_completed(self) -> bool:
        return all(s.completed for s in self.lessons)

    @property
    def final_passed(self) -> bool:
        return bool(self.final_quizzes) and all(q.passed for q in self.final_quizzes)

    def lesson_state(self, lesson_id: int) -> LessonState | None:
        return next((s for s in self.lessons if s.lesson.id == lesson_id), None)

    def quiz_state(self, quiz_id: int) -> QuizState | None:
        for q in [*self.final_quizzes, *(x for v in self.module_quizzes.values() for x in v)]:
            if q.quiz.id == quiz_id:
                return q
        return None


def load_course_tree(db: Session, course_id: int) -> Course:
    return db.scalar(
        select(Course)
        .where(Course.id == course_id)
        .options(selectinload(Course.modules).selectinload(Module.lessons).selectinload(Lesson.materials))
    )


def compute_course_state(db: Session, course: Course, user_id: int | None) -> CourseState:
    lessons = [(m, l) for m in course.modules for l in m.lessons]
    lesson_ids = [l.id for _, l in lessons]
    progress: dict[int, LessonProgress] = {}
    if user_id and lesson_ids:
        for p in db.scalars(
            select(LessonProgress).where(LessonProgress.user_id == user_id, LessonProgress.lesson_id.in_(lesson_ids))
        ):
            progress[p.lesson_id] = p

    quizzes = list(db.scalars(select(Quiz).where(Quiz.course_id == course.id).order_by(Quiz.id)))
    attempts: dict[int, list[QuizAttempt]] = {}
    if user_id and quizzes:
        for a in db.scalars(
            select(QuizAttempt).where(QuizAttempt.user_id == user_id, QuizAttempt.quiz_id.in_([q.id for q in quizzes]))
        ):
            attempts.setdefault(a.quiz_id, []).append(a)

    def quiz_info(q: Quiz) -> tuple[bool, float | None, int]:
        tries = [a for a in attempts.get(q.id, []) if a.finished_at is not None]
        best = max((a.score_percent or 0 for a in tries), default=None)
        return any(a.passed for a in tries), best, len(attempts.get(q.id, []))

    module_quiz_map: dict[int, list[Quiz]] = {}
    finals: list[Quiz] = []
    for q in quizzes:
        if q.is_final:
            finals.append(q)
        elif q.module_id:
            module_quiz_map.setdefault(q.module_id, []).append(q)

    state = CourseState(course=course)
    prev_done = True  # gate for the next lesson
    module_lessons_done: dict[int, bool] = {}
    for idx, (module, lesson) in enumerate(lessons):
        p = progress.get(lesson.id)
        completed = bool(p and p.is_completed)
        if not course.sequential or not lesson.is_locked_by_prev or idx == 0:
            locked = False
        else:
            locked = not prev_done
        state.lessons.append(
            LessonState(lesson, module, locked, completed, p.watch_percent if p else 0.0, p.last_position_sec if p else 0)
        )
        module_lessons_done[module.id] = module_lessons_done.get(module.id, True) and completed

        is_last_in_module = idx == len(lessons) - 1 or lessons[idx + 1][0].id != module.id
        gate = completed
        if is_last_in_module:
            mq_states = []
            for q in module_quiz_map.get(module.id, []):
                passed, best, used = quiz_info(q)
                q_locked = course.sequential and not module_lessons_done[module.id]
                mq_states.append(QuizState(q, q_locked, passed, best, used))
            state.module_quizzes[module.id] = mq_states
            gate = completed and all(s.passed for s in mq_states)
        prev_done = gate

    # modules without lessons may still carry quizzes
    for module in course.modules:
        if module.id not in state.module_quizzes:
            state.module_quizzes[module.id] = [
                QuizState(q, False, *quiz_info(q)) for q in module_quiz_map.get(module.id, [])
            ]

    all_module_quizzes_passed = all(s.passed for v in state.module_quizzes.values() for s in v)
    for q in finals:
        passed, best, used = quiz_info(q)
        locked = course.sequential and not (state.all_lessons_completed and all_module_quizzes_passed)
        state.final_quizzes.append(QuizState(q, locked, passed, best, used))
    return state


def get_enrollment(db: Session, user_id: int, course_id: int) -> Enrollment | None:
    return db.scalar(select(Enrollment).where(Enrollment.user_id == user_id, Enrollment.course_id == course_id))
