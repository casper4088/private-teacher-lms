import posixpath
import uuid
from pathlib import PurePosixPath
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from fastapi.responses import FileResponse, RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_lesson_or_404, is_staff_for, require_learning_access
from app.core.config import settings
from app.core.database import get_db, utcnow
from app.core.security import create_stream_token, decode_token, get_current_user, verify_file_signature
from app.models import Assignment, Lesson, LessonComment, LessonNote, User
from app.schemas import (
    AssignmentOut,
    CommentIn,
    CommentOut,
    HeartbeatIn,
    HeartbeatOut,
    LessonDetail,
    MaterialOut,
    NoteIn,
    NoteOut,
    ProgressOut,
)
from app.services import gamification
from app.services.completion import issue_if_eligible
from app.services.learning import apply_heartbeat, compute_course_state, get_enrollment, load_course_tree
from app.services.storage import LocalStorage, get_storage

router = APIRouter(tags=["lessons"])

MAX_ASSIGNMENT_BYTES = 50 * 1024 * 1024
ASSIGNMENT_EXT = {".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".zip", ".rar", ".jpg", ".jpeg", ".png", ".txt"}


def assignment_out(a: Assignment) -> AssignmentOut:
    out = AssignmentOut.model_validate(a)
    out.download_url = get_storage().presigned_url(a.file_url, download_name=a.file_name)
    return out


def _check_unlocked(db: Session, user: User, lesson: Lesson, course) -> tuple:
    require_learning_access(db, user, course)
    tree = load_course_tree(db, course.id)
    state = compute_course_state(db, tree, user.id)
    ls = state.lesson_state(lesson.id)
    if ls and ls.locked and not is_staff_for(user, course):
        raise HTTPException(status.HTTP_423_LOCKED, "Bu dars hali qulflangan: avval oldingi darsni yakunlang")
    return state, ls


def stream_url(lesson: Lesson, user: User, playlist: str = "master.m3u8") -> str:
    token = create_stream_token(user.id, lesson.id)
    return f"{settings.public_api_url}{settings.api_prefix}/lessons/{lesson.id}/stream/{playlist}?token={token}"


@router.get("/lessons/{lesson_id}", response_model=LessonDetail)
def get_lesson(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lesson, module, course = get_lesson_or_404(db, lesson_id)
    state, ls = _check_unlocked(db, user, lesson, course)

    order = [s.lesson.id for s in state.lessons]
    idx = order.index(lesson.id)
    prev_id = order[idx - 1] if idx > 0 else None
    next_id = order[idx + 1] if idx + 1 < len(order) else None
    next_locked = bool(next_id and state.lesson_state(next_id).locked)

    from app.models import LessonProgress

    p = db.scalar(select(LessonProgress).where(LessonProgress.user_id == user.id, LessonProgress.lesson_id == lesson.id))
    enrollment = get_enrollment(db, user.id, course.id)
    if enrollment:
        enrollment.last_lesson_id = lesson.id
        db.commit()

    storage = get_storage()
    materials = [
        MaterialOut(id=m.id, title=m.title, file_type=m.file_type, size_bytes=m.size_bytes,
                    download_url=storage.presigned_url(m.file_url, download_name=f"{m.title}.{m.file_type}"))
        for m in lesson.materials
    ]
    a = db.scalar(select(Assignment).where(Assignment.user_id == user.id, Assignment.lesson_id == lesson.id)
                  .order_by(Assignment.id.desc()))
    return LessonDetail(
        id=lesson.id, title=lesson.title, description=lesson.description, course_id=course.id,
        course_slug=course.slug, course_title=course.title, module_id=module.id, module_title=module.title,
        duration_sec=lesson.duration_sec, min_watch_percent=lesson.min_watch_percent, video_status=lesson.video_status,
        hls_url=stream_url(lesson, user) if lesson.video_hls_url and lesson.video_status == "ready" else None,
        heartbeat_interval_sec=settings.heartbeat_interval_sec, materials=materials,
        progress=ProgressOut(
            last_position_sec=p.last_position_sec, watched_seconds=p.watched_seconds, watch_percent=p.watch_percent,
            is_completed=p.is_completed, completed_at=p.completed_at,
        ) if p else ProgressOut(),
        prev_lesson_id=prev_id, next_lesson_id=next_id, next_locked=next_locked,
        has_assignment=lesson.has_assignment, assignment_task=lesson.assignment_task,
        assignment_due_at=lesson.assignment_due_at, assignment=assignment_out(a) if a else None,
    )


@router.get("/lessons/{lesson_id}/stream/{path:path}")
def stream_playlist(lesson_id: int, path: str, token: str = Query(...), db: Session = Depends(get_db)):
    """Serves HLS playlists with every segment rewritten to a short-lived presigned URL.

    Video files are never reachable by a permanent public link.
    """
    payload = decode_token(token, "stream")
    if payload.get("lesson") != lesson_id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Token bu dars uchun emas")
    lesson = db.get(Lesson, lesson_id)
    if lesson is None or not lesson.video_hls_url:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Video topilmadi")
    if not path.endswith(".m3u8") or ".." in PurePosixPath(path).parts:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Noto'g'ri yo'l")
    base = posixpath.dirname(lesson.video_hls_url)
    key = posixpath.normpath(posixpath.join(base, path))
    if not key.startswith(base + "/"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Noto'g'ri yo'l")
    storage = get_storage()
    try:
        text = storage.get_bytes(key).decode()
    except Exception:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Playlist topilmadi")

    sub_dir = posixpath.dirname(path)
    out = []
    for line in text.splitlines():
        if line and not line.startswith("#"):
            rel = posixpath.normpath(posixpath.join(sub_dir, line)) if sub_dir else line
            if line.endswith(".m3u8"):
                line = f"{settings.public_api_url}{settings.api_prefix}/lessons/{lesson_id}/stream/{quote(rel)}?token={token}"
            else:
                line = storage.presigned_url(posixpath.join(base, rel))
        out.append(line)
    return Response("\n".join(out) + "\n", media_type="application/vnd.apple.mpegurl",
                    headers={"Cache-Control": "private, no-store"})


@router.post("/lessons/{lesson_id}/heartbeat", response_model=HeartbeatOut)
def heartbeat(lesson_id: int, data: HeartbeatIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lesson, module, course = get_lesson_or_404(db, lesson_id)
    _check_unlocked(db, user, lesson, course)
    result = apply_heartbeat(db, user.id, lesson, data.start_sec, data.end_sec, data.position_sec)
    cert_id = None
    if result.just_completed:
        db.flush()
        gamification.on_lesson_completed(db, user)
        cert = issue_if_eligible(db, user, course.id)
        cert_id = cert.id if cert else None
    db.commit()
    p = result.progress
    return HeartbeatOut(
        last_position_sec=p.last_position_sec, watched_seconds=p.watched_seconds, watch_percent=p.watch_percent,
        is_completed=p.is_completed, completed_at=p.completed_at, accepted_seconds=round(result.accepted_seconds, 2),
        just_completed=result.just_completed, certificate_id=cert_id,
    )


# ---------------------------------------------------------------- notes & Q&A

@router.get("/lessons/{lesson_id}/notes", response_model=list[NoteOut])
def list_notes(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return list(db.scalars(select(LessonNote).where(LessonNote.user_id == user.id, LessonNote.lesson_id == lesson_id)
                           .order_by(LessonNote.id)))


@router.post("/lessons/{lesson_id}/notes", response_model=NoteOut, status_code=201)
def add_note(lesson_id: int, data: NoteIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_learning_access(db, user, course)
    note = LessonNote(user_id=user.id, lesson_id=lesson.id, text=data.text, position_sec=data.position_sec)
    db.add(note)
    db.commit()
    return note


@router.delete("/notes/{note_id}", status_code=204)
def delete_note(note_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    note = db.get(LessonNote, note_id)
    if note is None or note.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Eslatma topilmadi")
    db.delete(note)
    db.commit()


@router.get("/lessons/{lesson_id}/comments", response_model=list[CommentOut])
def list_comments(lesson_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_learning_access(db, user, course)
    rows = db.scalars(select(LessonComment).where(LessonComment.lesson_id == lesson_id).order_by(LessonComment.id))
    return [CommentOut(id=c.id, text=c.text, parent_id=c.parent_id, user_name=c.user.full_name, user_role=c.user.role,
                       created_at=c.created_at) for c in rows]


@router.post("/lessons/{lesson_id}/comments", response_model=CommentOut, status_code=201)
def add_comment(lesson_id: int, data: CommentIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_learning_access(db, user, course)
    if data.parent_id:
        parent = db.get(LessonComment, data.parent_id)
        if parent is None or parent.lesson_id != lesson_id:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "Javob berilayotgan izoh topilmadi")
    c = LessonComment(user_id=user.id, lesson_id=lesson_id, parent_id=data.parent_id, text=data.text)
    db.add(c)
    db.commit()
    return CommentOut(id=c.id, text=c.text, parent_id=c.parent_id, user_name=user.full_name, user_role=user.role,
                      created_at=c.created_at)


# ---------------------------------------------------------------- practical assignment

@router.post("/lessons/{lesson_id}/assignment", response_model=AssignmentOut, status_code=201)
def submit_assignment(
    lesson_id: int,
    file: UploadFile = File(...),
    comment: str | None = Form(default=None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    _check_unlocked(db, user, lesson, course)
    if not lesson.has_assignment:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Bu darsda amaliy topshiriq yo'q")
    name = file.filename or "file"
    ext = PurePosixPath(name).suffix.lower()
    if ext not in ASSIGNMENT_EXT:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Ruxsat etilmagan fayl turi: {ext}")
    file.file.seek(0, 2)
    size = file.file.tell()
    file.file.seek(0)
    if size > MAX_ASSIGNMENT_BYTES:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, "Fayl hajmi 50 MB dan oshmasligi kerak")
    existing = db.scalar(select(Assignment).where(Assignment.user_id == user.id, Assignment.lesson_id == lesson.id)
                         .order_by(Assignment.id.desc()))
    if existing and existing.status == "graded":
        raise HTTPException(status.HTTP_409_CONFLICT, "Topshiriq allaqachon baholangan")
    key = f"assignments/{lesson.id}/{user.id}/{uuid.uuid4().hex}{ext}"
    get_storage().put_stream(key, file.file, file.content_type)
    if existing:
        existing.file_url, existing.file_name, existing.comment = key, name, comment
        existing.status, existing.grade, existing.feedback = "submitted", None, None
        a = existing
    else:
        a = Assignment(user_id=user.id, lesson_id=lesson.id, file_url=key, file_name=name, comment=comment)
        db.add(a)
    db.commit()
    return assignment_out(a)


# ---------------------------------------------------------------- signed local files (dev storage backend)

@router.get("/files/{key:path}", include_in_schema=False)
def serve_file(key: str, exp: int, sig: str, name: str | None = None):
    storage = get_storage()
    if not verify_file_signature(key, exp, sig):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Havola muddati o'tgan")
    if not isinstance(storage, LocalStorage):
        return RedirectResponse(storage.presigned_url(key, download_name=name))
    path = storage.local_path(key)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Fayl topilmadi")
    media = None
    if key.endswith(".m3u8"):
        media = "application/vnd.apple.mpegurl"
    elif key.endswith(".ts"):
        media = "video/mp2t"
    return FileResponse(path, media_type=media, filename=name)
