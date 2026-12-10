from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import get_course_or_404, is_staff_for, require_learning_access
from app.core.database import get_db, utcnow
from app.core.security import get_current_user
from app.models import Question, Quiz, QuizAttempt, User
from app.schemas import AttemptResult, AttemptStartOut, SubmitIn
from app.services import gamification
from app.services.cache import rate_limit
from app.services.completion import issue_if_eligible
from app.services.learning import compute_course_state, load_course_tree
from app.services.quiz_engine import build_layout, grade, render_question

router = APIRouter(prefix="/quizzes", tags=["quizzes"])

GRACE_SECONDS = 15  # network latency allowance after the timer hits zero


def _attempts_used(db: Session, user_id: int, quiz_id: int) -> int:
    return db.scalar(select(func.count()).select_from(QuizAttempt)
                     .where(QuizAttempt.user_id == user_id, QuizAttempt.quiz_id == quiz_id)) or 0


def _serve(db: Session, quiz: Quiz, attempt: QuizAttempt, used: int) -> AttemptStartOut:
    qmap = {q.id: q for q in quiz.questions}
    questions = [render_question(qmap[i["question_id"]], i) for i in attempt.layout_json if i["question_id"] in qmap]
    return AttemptStartOut(
        attempt_id=attempt.id, quiz_id=quiz.id, quiz_title=quiz.title, started_at=attempt.started_at,
        deadline_at=attempt.deadline_at, server_time=utcnow(), attempts_used=used, max_attempts=quiz.max_attempts,
        questions=questions,
    )


def _finish(db: Session, quiz: Quiz, attempt: QuizAttempt, answers: dict, auto: bool, user: User) -> AttemptResult:
    qmap = {q.id: q for q in quiz.questions}
    questions = [qmap[i["question_id"]] for i in attempt.layout_json if i["question_id"] in qmap]
    score, details = grade(questions, answers)
    had_pass = db.scalar(select(QuizAttempt.id).where(
        QuizAttempt.user_id == user.id, QuizAttempt.quiz_id == quiz.id, QuizAttempt.passed.is_(True)))
    attempt.answers_json = answers
    attempt.score_percent = score
    attempt.passed = score >= quiz.pass_score
    attempt.finished_at = utcnow()
    attempt.auto_finished = auto
    db.flush()

    cert_id = None
    if attempt.passed:
        gamification.on_quiz_passed(db, user, score, first_pass=not had_pass)
        cert = issue_if_eligible(db, user, quiz.course_id)
        cert_id = cert.id if cert else None
    db.commit()

    used = _attempts_used(db, user.id, quiz.id)
    if quiz.show_answers:
        for d, q in zip(details, questions):
            d["correct_answer"] = q.correct_answer_json
    return AttemptResult(
        attempt_id=attempt.id, score_percent=score, passed=attempt.passed, pass_score=quiz.pass_score,
        auto_finished=auto, attempts_used=used,
        attempts_left=None if quiz.max_attempts is None else max(0, quiz.max_attempts - used),
        details=details if quiz.show_answers else [{"question_id": d["question_id"], "correct": d["correct"]} for d in details],
        certificate_id=cert_id,
    )


def _expired(attempt: QuizAttempt) -> bool:
    return attempt.deadline_at is not None and utcnow() > attempt.deadline_at + timedelta(seconds=GRACE_SECONDS)


@router.get("/{quiz_id}")
def quiz_info(quiz_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    quiz = db.get(Quiz, quiz_id)
    if quiz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Test topilmadi")
    course = get_course_or_404(db, quiz.course_id)
    require_learning_access(db, user, course)
    state = compute_course_state(db, load_course_tree(db, course.id), user.id)
    qs = state.quiz_state(quiz.id)
    history = db.scalars(select(QuizAttempt).where(QuizAttempt.user_id == user.id, QuizAttempt.quiz_id == quiz.id)
                         .order_by(QuizAttempt.id))
    return {
        "id": quiz.id, "title": quiz.title, "course_slug": course.slug, "course_title": course.title,
        "is_final": quiz.is_final, "time_limit_min": quiz.time_limit_min, "pass_score": quiz.pass_score,
        "max_attempts": quiz.max_attempts, "questions_count": quiz.questions_per_attempt or len(quiz.questions),
        "locked": bool(qs and qs.locked and not is_staff_for(user, course)), "passed": bool(qs and qs.passed),
        "best_score": qs.best_score if qs else None,
        "attempts": [{"id": a.id, "score_percent": a.score_percent, "passed": a.passed, "started_at": a.started_at,
                      "finished_at": a.finished_at} for a in history],
    }


@router.post("/{quiz_id}/start", response_model=AttemptStartOut)
def start_quiz(quiz_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    quiz = db.get(Quiz, quiz_id)
    if quiz is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Test topilmadi")
    course = get_course_or_404(db, quiz.course_id)
    require_learning_access(db, user, course)
    if not quiz.questions:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Testda savollar yo'q")
    state = compute_course_state(db, load_course_tree(db, course.id), user.id)
    qs = state.quiz_state(quiz.id)
    if qs and qs.locked and not is_staff_for(user, course):
        raise HTTPException(status.HTTP_423_LOCKED, "Test hali ochilmagan: avval barcha darslarni yakunlang")

    # Resume an unfinished attempt instead of burning a new one; auto-close expired ones.
    open_attempt = db.scalar(select(QuizAttempt).where(
        QuizAttempt.user_id == user.id, QuizAttempt.quiz_id == quiz.id, QuizAttempt.finished_at.is_(None)))
    if open_attempt is not None:
        if not _expired(open_attempt):
            return _serve(db, quiz, open_attempt, _attempts_used(db, user.id, quiz.id))
        _finish(db, quiz, open_attempt, open_attempt.answers_json or {}, True, user)

    if qs and qs.passed and quiz.is_final and not is_staff_for(user, course):
        raise HTTPException(status.HTTP_409_CONFLICT, "Siz bu testdan allaqachon o'tgansiz")
    used = _attempts_used(db, user.id, quiz.id)
    if quiz.max_attempts is not None and used >= quiz.max_attempts:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Urinishlar soni tugadi")
    now = utcnow()
    attempt = QuizAttempt(
        user_id=user.id, quiz_id=quiz.id, layout_json=build_layout(quiz), started_at=now,
        deadline_at=now + timedelta(minutes=quiz.time_limit_min) if quiz.time_limit_min else None,
    )
    db.add(attempt)
    db.commit()
    return _serve(db, quiz, attempt, used + 1)


@router.post("/attempts/{attempt_id}/submit", response_model=AttemptResult,
             dependencies=[Depends(rate_limit("quiz_submit", "rate_limit_quiz_submit"))])
def submit(attempt_id: int, data: SubmitIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    attempt = db.get(QuizAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Urinish topilmadi")
    if attempt.finished_at is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Bu urinish allaqachon yakunlangan")
    quiz = db.get(Quiz, attempt.quiz_id)
    # After the deadline the attempt is closed automatically; answers that arrive late are still graded
    # only if within the grace window, otherwise only the answers saved before the deadline count.
    auto = attempt.deadline_at is not None and utcnow() > attempt.deadline_at
    answers = data.answers if not _expired(attempt) else (attempt.answers_json or {})
    return _finish(db, quiz, attempt, answers, auto, user)


@router.put("/attempts/{attempt_id}/answers")
def save_answers(attempt_id: int, data: SubmitIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Autosave: lets an attempt resume after reload and preserves answers if the timer expires."""
    attempt = db.get(QuizAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Urinish topilmadi")
    if attempt.finished_at is not None or _expired(attempt):
        raise HTTPException(status.HTTP_409_CONFLICT, "Urinish yakunlangan")
    attempt.answers_json = data.answers
    db.commit()
    return {"ok": True}


@router.get("/attempts/{attempt_id}/answers")
def get_saved_answers(attempt_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    attempt = db.get(QuizAttempt, attempt_id)
    if attempt is None or attempt.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Urinish topilmadi")
    return {"answers": attempt.answers_json or {}}


def question_count(db: Session, quiz_id: int) -> int:
    return db.scalar(select(func.count()).select_from(Question).where(Question.quiz_id == quiz_id)) or 0
