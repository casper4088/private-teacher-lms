"""Admin and trainer panel API."""

import csv
import io
import re
import uuid
from datetime import datetime
from pathlib import PurePosixPath

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import case, distinct, func, or_, select
from sqlalchemy.orm import Session

from app.api.auth import ensure_unique_contacts
from app.api.certificates import cert_out
from app.api.courses import build_detail, course_card
from app.api.deps import get_course_or_404, get_lesson_or_404, require_course_editor
from app.api.lessons import assignment_out
from app.core.database import get_db, utcnow
from app.core.security import hash_password, require_roles
from app.models import (
    Assignment,
    Certificate,
    Course,
    Enrollment,
    Group,
    Lesson,
    LessonMaterial,
    LessonProgress,
    Module,
    Question,
    Quiz,
    QuizAttempt,
    Role,
    User,
)
from app.schemas import (
    AdminUserCreate,
    AdminUserUpdate,
    AssignmentReviewItem,
    CertSettingsIn,
    CertSettingsOut,
    CourseCard,
    CourseDetail,
    CourseIn,
    CourseUpdate,
    GradeIn,
    GroupIn,
    GroupMembersIn,
    GroupOut,
    ImportResult,
    LessonIn,
    LessonUpdate,
    MaterialOut,
    ModuleIn,
    QuestionAdminOut,
    QuestionIn,
    QuizAdminOut,
    QuizIn,
    QuizUpdate,
    ReorderIn,
    UserOut,
    _normalize_phone,
)
from app.services.cache import cache_bump
from app.services.cert_generator import get_cert_settings
from app.services.learning import load_course_tree, compute_course_state
from app.services.notify import notify
from app.services.quiz_engine import validate_question_payload
from app.services.storage import get_storage

router = APIRouter(prefix="/admin", tags=["admin"])

staff = require_roles(Role.TRAINER, Role.ADMIN)
admin_only = require_roles(Role.ADMIN)

VIDEO_EXT = {".mp4", ".mov", ".mkv", ".webm", ".avi", ".m4v"}
MATERIAL_EXT = {".pdf", ".ppt", ".pptx", ".doc", ".docx", ".xls", ".xlsx", ".zip", ".txt", ".png", ".jpg", ".jpeg"}


def slugify(text: str) -> str:
    table = str.maketrans({"ʻ": "", "ʼ": "", "‘": "", "’": "", "'": "", "`": ""})
    s = re.sub(r"[^a-z0-9]+", "-", text.lower().translate(table)).strip("-")
    return s or uuid.uuid4().hex[:8]


def unique_slug(db: Session, base: str, exclude_id: int | None = None) -> str:
    slug, n = base, 2
    while True:
        q = select(Course.id).where(Course.slug == slug)
        if exclude_id:
            q = q.where(Course.id != exclude_id)
        if db.scalar(q) is None:
            return slug
        slug, n = f"{base}-{n}", n + 1


def _editable_course(db: Session, course_id: int, user: User) -> Course:
    course = get_course_or_404(db, course_id)
    require_course_editor(user, course)
    return course


def _changed(db: Session) -> None:
    db.commit()
    cache_bump("catalog")


# ================================================================== users

@router.get("/users", response_model=list[UserOut])
def list_users(
    q: str | None = None, role: str | None = None, region: str | None = None,
    limit: int = Query(default=50, le=500), offset: int = 0,
    _: User = Depends(admin_only), db: Session = Depends(get_db),
):
    stmt = select(User)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(User.full_name.ilike(like), User.email.ilike(like), User.phone.ilike(like),
                              User.school.ilike(like)))
    if role:
        stmt = stmt.where(User.role == role)
    if region:
        stmt = stmt.where(User.region == region)
    return list(db.scalars(stmt.order_by(User.id.desc()).limit(limit).offset(offset)))


@router.post("/users", response_model=UserOut, status_code=201)
def create_user(data: AdminUserCreate, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    if data.role not in set(Role):
        raise HTTPException(400, "Noto'g'ri rol")
    email = data.email.lower() if data.email else None
    ensure_unique_contacts(db, data.phone, email)
    u = User(full_name=data.full_name, phone=data.phone, email=email, password_hash=hash_password(data.password),
             role=data.role, region=data.region, school=data.school, subject=data.subject)
    db.add(u)
    db.commit()
    return u


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, data: AdminUserUpdate, me: User = Depends(admin_only), db: Session = Depends(get_db)):
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Foydalanuvchi topilmadi")
    values = data.model_dump(exclude_unset=True)
    if "role" in values and values["role"] not in set(Role):
        raise HTTPException(400, "Noto'g'ri rol")
    if u.id == me.id and (values.get("role", me.role) != Role.ADMIN or values.get("is_active") is False):
        raise HTTPException(400, "O'zingizni admin huquqidan mahrum qila olmaysiz")
    if values.get("email"):
        values["email"] = values["email"].lower()
    ensure_unique_contacts(db, values.get("phone"), values.get("email"), exclude_id=u.id)
    password = values.pop("password", None)
    for k, v in values.items():
        setattr(u, k, v)
    if password:
        u.password_hash = hash_password(password)
    db.commit()
    return u


IMPORT_COLUMNS = {
    "full_name": {"full_name", "fio", "f.i.sh", "f.i.sh.", "ism", "ism familiya", "name"},
    "phone": {"phone", "telefon", "tel"},
    "email": {"email", "e-mail", "pochta"},
    "region": {"region", "hudud", "viloyat"},
    "school": {"school", "maktab"},
    "subject": {"subject", "fan"},
    "password": {"password", "parol"},
    "group": {"group", "guruh"},
}


def _read_table(upload: UploadFile) -> list[dict[str, str]]:
    raw = upload.file.read()
    name = (upload.filename or "").lower()
    rows: list[list] = []
    if name.endswith(".xlsx"):
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
        rows = [list(r) for r in wb.active.iter_rows(values_only=True)]
    elif name.endswith(".csv"):
        text = raw.decode("utf-8-sig", errors="replace")
        dialect = csv.Sniffer().sniff(text[:2048], delimiters=",;\t") if text.strip() else csv.excel
        rows = list(csv.reader(io.StringIO(text), dialect))
    else:
        raise HTTPException(400, "Faqat .xlsx yoki .csv fayl qabul qilinadi")
    if not rows:
        return []
    header = [str(h or "").strip().lower() for h in rows[0]]
    mapping = {}
    for idx, h in enumerate(header):
        for field, aliases in IMPORT_COLUMNS.items():
            if h in aliases:
                mapping[idx] = field
    if "full_name" not in mapping.values():
        raise HTTPException(400, "Faylda 'full_name' (F.I.Sh.) ustuni topilmadi")
    out = []
    for r in rows[1:]:
        item = {mapping[i]: str(v).strip() for i, v in enumerate(r) if i in mapping and v not in (None, "")}
        if any(item.values()):
            out.append(item)
    return out


@router.post("/users/import", response_model=ImportResult)
def import_users(
    file: UploadFile = File(...), default_password: str = Form(default="12345678"),
    _: User = Depends(admin_only), db: Session = Depends(get_db),
):
    """Bulk-register learners from Excel/CSV. Existing users (matched by phone/email) are updated."""
    created = updated = skipped = 0
    errors: list[str] = []
    for line_no, row in enumerate(_read_table(file), start=2):
        try:
            phone = _normalize_phone(row.get("phone"))
        except ValueError:
            errors.append(f"{line_no}-qator: telefon raqam noto'g'ri")
            skipped += 1
            continue
        email = row.get("email", "").lower() or None
        if not row.get("full_name") or not (phone or email):
            errors.append(f"{line_no}-qator: F.I.Sh. va telefon yoki email majburiy")
            skipped += 1
            continue
        conds = [c for c in (User.phone == phone if phone else None, User.email == email if email else None) if c is not None]
        user = db.scalar(select(User).where(or_(*conds)))
        if user:
            for f in ("full_name", "region", "school", "subject"):
                if row.get(f):
                    setattr(user, f, row[f])
            updated += 1
        else:
            user = User(full_name=row["full_name"], phone=phone, email=email, region=row.get("region"),
                        school=row.get("school"), subject=row.get("subject"), role=Role.LEARNER,
                        password_hash=hash_password(row.get("password") or default_password))
            db.add(user)
            created += 1
        if row.get("group"):
            group = db.scalar(select(Group).where(Group.name == row["group"]))
            if group is None:
                group = Group(name=row["group"])
                db.add(group)
            db.flush()
            if user not in group.members:
                group.members.append(user)
                _enroll_group_courses(db, group, [user])
        db.flush()
    db.commit()
    return ImportResult(created=created, updated=updated, skipped=skipped, errors=errors[:100])


# ================================================================== groups

def _group_out(g: Group) -> GroupOut:
    return GroupOut(id=g.id, name=g.name, description=g.description, members_count=len(g.members),
                    course_ids=[c.id for c in g.courses])


def _enroll_group_courses(db: Session, group: Group, users: list[User]) -> None:
    for c in group.courses:
        for u in users:
            if db.scalar(select(Enrollment.id).where(Enrollment.user_id == u.id, Enrollment.course_id == c.id)) is None:
                db.add(Enrollment(user_id=u.id, course_id=c.id))


@router.get("/groups", response_model=list[GroupOut])
def list_groups(_: User = Depends(admin_only), db: Session = Depends(get_db)):
    return [_group_out(g) for g in db.scalars(select(Group).order_by(Group.name))]


@router.post("/groups", response_model=GroupOut, status_code=201)
def create_group(data: GroupIn, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    if db.scalar(select(Group.id).where(Group.name == data.name)):
        raise HTTPException(409, "Bunday guruh mavjud")
    g = Group(name=data.name, description=data.description)
    db.add(g)
    db.commit()
    return _group_out(g)


@router.get("/groups/{group_id}/members", response_model=list[UserOut])
def group_members_list(group_id: int, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    g = db.get(Group, group_id) or _404("Guruh")
    return g.members


@router.post("/groups/{group_id}/members", response_model=GroupOut)
def add_members(group_id: int, data: GroupMembersIn, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    g = db.get(Group, group_id) or _404("Guruh")
    new = [u for u in db.scalars(select(User).where(User.id.in_(data.user_ids))) if u not in g.members]
    g.members.extend(new)
    _enroll_group_courses(db, g, new)
    db.commit()
    return _group_out(g)


@router.delete("/groups/{group_id}/members/{user_id}", response_model=GroupOut)
def remove_member(group_id: int, user_id: int, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    g = db.get(Group, group_id) or _404("Guruh")
    g.members = [m for m in g.members if m.id != user_id]
    db.commit()
    return _group_out(g)


@router.post("/groups/{group_id}/courses/{course_id}", response_model=GroupOut)
def assign_course(group_id: int, course_id: int, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    """Attach a course to a group: all members get access and are enrolled."""
    g = db.get(Group, group_id) or _404("Guruh")
    course = get_course_or_404(db, course_id)
    if course not in g.courses:
        g.courses.append(course)
    db.flush()
    _enroll_group_courses(db, g, list(g.members))
    for u in g.members:
        notify(db, u, "Sizga yangi kurs biriktirildi", f"«{course.title}» kursi kabinetingizda paydo bo'ldi.",
               f"/courses/{course.slug}")
    db.commit()
    return _group_out(g)


@router.delete("/groups/{group_id}/courses/{course_id}", response_model=GroupOut)
def unassign_course(group_id: int, course_id: int, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    g = db.get(Group, group_id) or _404("Guruh")
    g.courses = [c for c in g.courses if c.id != course_id]
    db.commit()
    return _group_out(g)


def _404(what: str):
    raise HTTPException(404, f"{what} topilmadi")


# ================================================================== courses

@router.get("/courses", response_model=list[CourseCard])
def admin_courses(user: User = Depends(staff), db: Session = Depends(get_db)):
    stmt = select(Course).order_by(Course.id.desc())
    if user.role == Role.TRAINER:
        stmt = stmt.where(Course.author_id == user.id)
    out = []
    for c in db.scalars(stmt):
        n = db.scalar(select(func.count(Lesson.id)).join(Module).where(Module.course_id == c.id))
        out.append(course_card(c, n or 0))
    return out


@router.get("/courses/{course_id}", response_model=CourseDetail)
def admin_course_detail(course_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    _editable_course(db, course_id, user)
    tree = load_course_tree(db, course_id)
    return build_detail(db, compute_course_state(db, tree, None), user, False)


@router.post("/courses", response_model=CourseCard, status_code=201)
def create_course(data: CourseIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    course = Course(
        title=data.title, slug=unique_slug(db, slugify(data.slug or data.title)), description=data.description,
        thumbnail_url=data.thumbnail_url, hours_count=data.hours_count, pass_score=data.pass_score,
        is_open=data.is_open, sequential=data.sequential, author_id=user.id, is_published=False,
    )
    db.add(course)
    _changed(db)
    return course_card(course, 0)


@router.patch("/courses/{course_id}", response_model=CourseCard)
def update_course(course_id: int, data: CourseUpdate, user: User = Depends(staff), db: Session = Depends(get_db)):
    course = _editable_course(db, course_id, user)
    values = data.model_dump(exclude_unset=True)
    if "author_id" in values and user.role != Role.ADMIN:
        values.pop("author_id")
    if values.get("slug"):
        values["slug"] = unique_slug(db, slugify(values["slug"]), exclude_id=course.id)
    for k, v in values.items():
        setattr(course, k, v)
    _changed(db)
    return course_card(course, 0)


@router.post("/courses/{course_id}/publish", response_model=CourseCard)
def publish_course(course_id: int, publish: bool = True, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    course = get_course_or_404(db, course_id)
    course.is_published = publish
    _changed(db)
    return course_card(course, 0)


@router.delete("/courses/{course_id}", status_code=204)
def delete_course(course_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    course = _editable_course(db, course_id, user)
    if db.scalar(select(Certificate.id).where(Certificate.course_id == course.id)):
        raise HTTPException(409, "Sertifikat berilgan kursni o'chirib bo'lmaydi; uni nashrdan oling")
    db.delete(course)
    _changed(db)


@router.post("/courses/{course_id}/thumbnail", response_model=CourseCard)
def upload_thumbnail(course_id: int, file: UploadFile = File(...), user: User = Depends(staff),
                     db: Session = Depends(get_db)):
    course = _editable_course(db, course_id, user)
    ext = PurePosixPath(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(400, "Rasm formati: png, jpg yoki webp")
    key = f"thumbnails/{course.id}-{uuid.uuid4().hex[:8]}{ext}"
    get_storage().put_stream(key, file.file, file.content_type)
    course.thumbnail_url = get_storage().presigned_url(key, expires_minutes=60 * 24 * 7)
    _changed(db)
    return course_card(course, 0)


@router.post("/courses/{course_id}/reorder", response_model=CourseDetail)
def reorder(course_id: int, data: ReorderIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    """Persist a drag-and-drop result: module order and lesson order (lessons may move between modules)."""
    course = _editable_course(db, course_id, user)
    tree = load_course_tree(db, course.id)
    modules = {m.id: m for m in tree.modules}
    lessons = {l.id: l for m in tree.modules for l in m.lessons}
    if {m.id for m in data.modules} != set(modules):
        raise HTTPException(400, "Barcha modullar ko'rsatilishi kerak")
    seen = [lid for m in data.modules for lid in m.lesson_ids]
    if sorted(seen) != sorted(lessons):
        raise HTTPException(400, "Barcha darslar bir martadan ko'rsatilishi kerak")
    for mi, m in enumerate(data.modules):
        modules[m.id].order_index = mi
        for li, lid in enumerate(m.lesson_ids):
            lessons[lid].module_id = m.id
            lessons[lid].order_index = li
    _changed(db)
    db.expire_all()
    tree = load_course_tree(db, course.id)
    return build_detail(db, compute_course_state(db, tree, None), user, False)


# ================================================================== modules

@router.post("/courses/{course_id}/modules", status_code=201)
def create_module(course_id: int, data: ModuleIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    course = _editable_course(db, course_id, user)
    idx = data.order_index
    if idx is None:
        idx = (db.scalar(select(func.max(Module.order_index)).where(Module.course_id == course.id)) or -1) + 1
    m = Module(course_id=course.id, title=data.title, order_index=idx)
    db.add(m)
    _changed(db)
    return {"id": m.id, "title": m.title, "order_index": m.order_index}


@router.patch("/modules/{module_id}")
def update_module(module_id: int, data: ModuleIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    m = db.get(Module, module_id) or _404("Modul")
    _editable_course(db, m.course_id, user)
    m.title = data.title
    if data.order_index is not None:
        m.order_index = data.order_index
    _changed(db)
    return {"id": m.id, "title": m.title, "order_index": m.order_index}


@router.delete("/modules/{module_id}", status_code=204)
def delete_module(module_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    m = db.get(Module, module_id) or _404("Modul")
    _editable_course(db, m.course_id, user)
    db.delete(m)
    _changed(db)


# ================================================================== lessons

def _lesson_admin(l: Lesson) -> dict:
    storage = get_storage()
    return {
        "id": l.id, "module_id": l.module_id, "title": l.title, "description": l.description,
        "order_index": l.order_index, "duration_sec": l.duration_sec, "min_watch_percent": l.min_watch_percent,
        "is_locked_by_prev": l.is_locked_by_prev, "video_status": l.video_status, "video_error": l.video_error,
        "has_video": bool(l.video_hls_url), "has_assignment": l.has_assignment, "assignment_task": l.assignment_task,
        "assignment_due_at": l.assignment_due_at,
        "materials": [MaterialOut(id=m.id, title=m.title, file_type=m.file_type, size_bytes=m.size_bytes,
                                  download_url=storage.presigned_url(m.file_url)).model_dump() for m in l.materials],
    }


@router.post("/modules/{module_id}/lessons", status_code=201)
def create_lesson(module_id: int, data: LessonIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    m = db.get(Module, module_id) or _404("Modul")
    course = _editable_course(db, m.course_id, user)
    idx = data.order_index
    if idx is None:
        idx = (db.scalar(select(func.max(Lesson.order_index)).where(Lesson.module_id == m.id)) or -1) + 1
    values = data.model_dump(exclude={"order_index", "duration_sec"})
    l = Lesson(module_id=m.id, order_index=idx, duration_sec=data.duration_sec or 0, **values)
    db.add(l)
    db.flush()
    if course.is_published:
        for e in db.scalars(select(Enrollment).where(Enrollment.course_id == course.id)):
            u = db.get(User, e.user_id)
            notify(db, u, "Yangi dars qo'shildi", f"«{course.title}»: {l.title}", f"/courses/{course.slug}")
    _changed(db)
    return _lesson_admin(l)


@router.get("/lessons/{lesson_id}")
def get_lesson_admin(lesson_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_course_editor(user, course)
    return _lesson_admin(lesson)


@router.patch("/lessons/{lesson_id}")
def update_lesson(lesson_id: int, data: LessonUpdate, user: User = Depends(staff), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_course_editor(user, course)
    values = data.model_dump(exclude_unset=True)
    if "module_id" in values:
        target = db.get(Module, values["module_id"])
        if target is None or target.course_id != course.id:
            raise HTTPException(400, "Modul shu kursga tegishli emas")
    for k, v in values.items():
        setattr(lesson, k, v)
    _changed(db)
    return _lesson_admin(lesson)


@router.delete("/lessons/{lesson_id}", status_code=204)
def delete_lesson(lesson_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_course_editor(user, course)
    db.delete(lesson)
    _changed(db)


@router.post("/lessons/{lesson_id}/upload-video")
def upload_video(lesson_id: int, file: UploadFile = File(...), user: User = Depends(staff),
                 db: Session = Depends(get_db)):
    """Store the source file and start FFmpeg -> HLS conversion in the Celery 'video' queue."""
    from app.tasks.celery_worker import enqueue_after_commit, transcode_video_task

    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_course_editor(user, course)
    ext = PurePosixPath(file.filename or "").suffix.lower()
    if ext not in VIDEO_EXT:
        raise HTTPException(400, f"Video formati qo'llab-quvvatlanmaydi: {ext}")
    key = f"sources/lesson-{lesson.id}/{uuid.uuid4().hex}{ext}"
    get_storage().put_stream(key, file.file, file.content_type or "video/mp4")
    lesson.video_source_key = key
    lesson.video_status = "processing"
    lesson.video_error = None
    enqueue_after_commit(db, transcode_video_task, lesson.id)
    _changed(db)
    db.refresh(lesson)
    return {"lesson_id": lesson.id, "video_status": lesson.video_status, "source_key": key}


@router.post("/lessons/{lesson_id}/materials", response_model=MaterialOut, status_code=201)
def upload_material(lesson_id: int, title: str = Form(...), file: UploadFile = File(...),
                    user: User = Depends(staff), db: Session = Depends(get_db)):
    lesson, _, course = get_lesson_or_404(db, lesson_id)
    require_course_editor(user, course)
    ext = PurePosixPath(file.filename or "").suffix.lower()
    if ext not in MATERIAL_EXT:
        raise HTTPException(400, f"Fayl turi qo'llab-quvvatlanmaydi: {ext}")
    key = f"materials/lesson-{lesson.id}/{uuid.uuid4().hex}{ext}"
    size = get_storage().put_stream(key, file.file, file.content_type)
    m = LessonMaterial(lesson_id=lesson.id, title=title, file_url=key, file_type=ext.lstrip("."), size_bytes=size)
    db.add(m)
    db.commit()
    return MaterialOut(id=m.id, title=m.title, file_type=m.file_type, size_bytes=m.size_bytes,
                       download_url=get_storage().presigned_url(key))


@router.delete("/materials/{material_id}", status_code=204)
def delete_material(material_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    m = db.get(LessonMaterial, material_id) or _404("Material")
    _, _, course = get_lesson_or_404(db, m.lesson_id)
    require_course_editor(user, course)
    db.delete(m)
    db.commit()


# ================================================================== quizzes

def _quiz_for_edit(db: Session, quiz_id: int, user: User) -> Quiz:
    quiz = db.get(Quiz, quiz_id) or _404("Test")
    _editable_course(db, quiz.course_id, user)
    return quiz


@router.get("/courses/{course_id}/quizzes", response_model=list[QuizAdminOut])
def list_quizzes(course_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    _editable_course(db, course_id, user)
    return list(db.scalars(select(Quiz).where(Quiz.course_id == course_id).order_by(Quiz.id)))


@router.post("/courses/{course_id}/quizzes", response_model=QuizAdminOut, status_code=201)
def create_quiz(course_id: int, data: QuizIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    course = _editable_course(db, course_id, user)
    if data.module_id:
        m = db.get(Module, data.module_id)
        if m is None or m.course_id != course.id:
            raise HTTPException(400, "Modul shu kursga tegishli emas")
    if not data.is_final and not data.module_id:
        raise HTTPException(400, "Modul testi uchun module_id kerak (yoki is_final=true)")
    quiz = Quiz(course_id=course.id, **data.model_dump())
    if quiz.is_final:
        quiz.module_id = None
    db.add(quiz)
    db.commit()
    return quiz


@router.get("/quizzes/{quiz_id}", response_model=QuizAdminOut)
def get_quiz(quiz_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    return _quiz_for_edit(db, quiz_id, user)


@router.patch("/quizzes/{quiz_id}", response_model=QuizAdminOut)
def update_quiz(quiz_id: int, data: QuizUpdate, user: User = Depends(staff), db: Session = Depends(get_db)):
    quiz = _quiz_for_edit(db, quiz_id, user)
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(quiz, k, v)
    if quiz.is_final:
        quiz.module_id = None
    db.commit()
    return quiz


@router.delete("/quizzes/{quiz_id}", status_code=204)
def delete_quiz(quiz_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    quiz = _quiz_for_edit(db, quiz_id, user)
    db.delete(quiz)
    db.commit()


@router.post("/quizzes/{quiz_id}/questions", response_model=QuestionAdminOut, status_code=201)
def add_question(quiz_id: int, data: QuestionIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    quiz = _quiz_for_edit(db, quiz_id, user)
    try:
        validate_question_payload(data.question_type, data.options, data.correct_answer)
    except ValueError as e:
        raise HTTPException(400, str(e))
    q = Question(quiz_id=quiz.id, text=data.text, question_type=data.question_type, options_json=data.options,
                 correct_answer_json=data.correct_answer, points=data.points)
    db.add(q)
    db.commit()
    return q


@router.put("/questions/{question_id}", response_model=QuestionAdminOut)
def update_question(question_id: int, data: QuestionIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    q = db.get(Question, question_id) or _404("Savol")
    _quiz_for_edit(db, q.quiz_id, user)
    try:
        validate_question_payload(data.question_type, data.options, data.correct_answer)
    except ValueError as e:
        raise HTTPException(400, str(e))
    q.text, q.question_type, q.points = data.text, data.question_type, data.points
    q.options_json, q.correct_answer_json = data.options, data.correct_answer
    db.commit()
    return q


@router.delete("/questions/{question_id}", status_code=204)
def delete_question(question_id: int, user: User = Depends(staff), db: Session = Depends(get_db)):
    q = db.get(Question, question_id) or _404("Savol")
    _quiz_for_edit(db, q.quiz_id, user)
    db.delete(q)
    db.commit()


# ================================================================== assignments review

@router.get("/assignments", response_model=list[AssignmentReviewItem])
def review_queue(status_filter: str | None = Query(default="submitted", alias="status"), course_id: int | None = None,
                 user: User = Depends(staff), db: Session = Depends(get_db)):
    stmt = select(Assignment).join(Lesson).join(Module).join(Course)
    if user.role == Role.TRAINER:
        stmt = stmt.where(Course.author_id == user.id)
    if status_filter:
        stmt = stmt.where(Assignment.status == status_filter)
    if course_id:
        stmt = stmt.where(Course.id == course_id)
    out = []
    for a in db.scalars(stmt.order_by(Assignment.created_at)):
        base = assignment_out(a).model_dump()
        course = db.get(Course, db.get(Module, a.lesson.module_id).course_id)
        out.append(AssignmentReviewItem(**base, user_id=a.user_id, user_name=a.user.full_name,
                                        lesson_title=a.lesson.title, course_title=course.title))
    return out


@router.post("/assignments/{assignment_id}/grade", response_model=AssignmentReviewItem)
def grade_assignment(assignment_id: int, data: GradeIn, user: User = Depends(staff), db: Session = Depends(get_db)):
    a = db.get(Assignment, assignment_id) or _404("Topshiriq")
    _, _, course = get_lesson_or_404(db, a.lesson_id)
    require_course_editor(user, course)
    if data.status not in ("graded", "returned"):
        raise HTTPException(400, "status: graded yoki returned")
    a.grade, a.feedback, a.status = data.grade, data.feedback, data.status
    a.reviewer_id, a.reviewed_at = user.id, utcnow()
    learner = db.get(User, a.user_id)
    verdict = f"Baho: {a.grade}/100" if a.status == "graded" else "Qayta ishlash uchun qaytarildi"
    notify(db, learner, "Amaliy topshiriq tekshirildi", f"«{a.lesson.title}» — {verdict}", f"/lessons/{a.lesson_id}")
    db.commit()
    base = assignment_out(a).model_dump()
    return AssignmentReviewItem(**base, user_id=a.user_id, user_name=learner.full_name, lesson_title=a.lesson.title,
                                course_title=course.title)


# ================================================================== certificates

@router.get("/certificates/settings", response_model=CertSettingsOut)
def get_settings_(_: User = Depends(admin_only), db: Session = Depends(get_db)):
    cs = get_cert_settings(db)
    db.commit()
    return CertSettingsOut(**{k: getattr(cs, k) for k in ("serial_prefix", "organization_name", "signer_name",
                                                          "signer_title", "extra_text")},
                           has_signature=bool(cs.signature_key), has_seal=bool(cs.seal_key))


@router.patch("/certificates/settings", response_model=CertSettingsOut)
def update_settings(data: CertSettingsIn, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    cs = get_cert_settings(db)
    for k, v in data.model_dump(exclude_unset=True).items():
        setattr(cs, k, v)
    db.commit()
    return get_settings_(_, db)


@router.post("/certificates/settings/{kind}", response_model=CertSettingsOut)
def upload_requisite(kind: str, file: UploadFile = File(...), _: User = Depends(admin_only),
                     db: Session = Depends(get_db)):
    if kind not in ("signature", "seal"):
        raise HTTPException(404, "signature yoki seal")
    ext = PurePosixPath(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg"}:
        raise HTTPException(400, "PNG yoki JPG rasm yuklang")
    key = f"cert-assets/{kind}-{uuid.uuid4().hex[:8]}{ext}"
    get_storage().put_stream(key, file.file, file.content_type)
    cs = get_cert_settings(db)
    setattr(cs, f"{kind}_key", key)
    db.commit()
    return get_settings_(_, db)


@router.get("/certificates/preview")
def preview_certificate(_: User = Depends(admin_only), db: Session = Depends(get_db)):
    """Renders a sample PDF with the current settings."""
    from weasyprint import HTML

    from app.services.cert_generator import TEMPLATES_DIR, format_serial, render_certificate_html

    cs = get_cert_settings(db)
    sample_cert = Certificate(serial_number=format_serial(cs.serial_prefix, utcnow().year, 1),
                              verify_uuid=uuid.UUID(int=0), final_score=95, issued_at=utcnow())
    sample_user = User(full_name="Namuna Foydalanuvchi")
    sample_course = Course(title="Raqamli pedagogika asoslari", hours_count=36)
    html = render_certificate_html(sample_cert, sample_user, sample_course, cs)
    pdf = HTML(string=html, base_url=str(TEMPLATES_DIR)).write_pdf()
    db.rollback()
    return StreamingResponse(io.BytesIO(pdf), media_type="application/pdf",
                             headers={"Content-Disposition": "inline; filename=preview.pdf"})


@router.get("/certificates")
def list_certificates(q: str | None = None, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    stmt = select(Certificate).join(User)
    if q:
        stmt = stmt.where(or_(Certificate.serial_number.ilike(f"%{q}%"), User.full_name.ilike(f"%{q}%")))
    return [{**cert_out(c).model_dump(), "full_name": c.user.full_name}
            for c in db.scalars(stmt.order_by(Certificate.id.desc()).limit(500))]


@router.post("/certificates/{cert_id}/revoke")
def revoke(cert_id: int, revoke: bool = True, _: User = Depends(admin_only), db: Session = Depends(get_db)):
    c = db.get(Certificate, cert_id) or _404("Sertifikat")
    c.status = "revoked" if revoke else "valid"
    db.commit()
    return {"id": c.id, "status": c.status}


# ================================================================== analytics

def _analytics_rows(db: Session, group_by: str, course_id: int | None):
    col = {"region": User.region, "school": User.school, "subject": User.subject}.get(group_by)
    if col is None:
        raise HTTPException(400, "group_by: region | school | subject")
    enroll_q = select(col.label("key"), func.count(Enrollment.id).label("enrolled"),
                      func.count(Enrollment.completed_at).label("completed"),
                      func.count(distinct(Enrollment.user_id)).label("learners")) \
        .join(User, User.id == Enrollment.user_id).group_by(col)
    score_q = select(col.label("key"), func.avg(QuizAttempt.score_percent).label("avg_score")) \
        .join(User, User.id == QuizAttempt.user_id).where(QuizAttempt.finished_at.is_not(None)).group_by(col)
    users_q = select(col.label("key"), func.count(User.id).label("users")).where(User.role == Role.LEARNER).group_by(col)
    if course_id:
        enroll_q = enroll_q.where(Enrollment.course_id == course_id)
        score_q = score_q.join(Quiz, Quiz.id == QuizAttempt.quiz_id).where(Quiz.course_id == course_id)
    users = {r.key: r.users for r in db.execute(users_q)}
    scores = {r.key: r.avg_score for r in db.execute(score_q)}
    rows = []
    seen = set()
    for r in db.execute(enroll_q):
        seen.add(r.key)
        rows.append({
            "key": r.key or "Ko'rsatilmagan", "users": users.get(r.key, 0), "learners": r.learners,
            "enrolled": r.enrolled, "completed": r.completed,
            "completion_rate": round(r.completed / r.enrolled * 100, 1) if r.enrolled else 0,
            "avg_score": round(scores[r.key], 1) if scores.get(r.key) is not None else None,
        })
    for k, n in users.items():
        if k not in seen:
            rows.append({"key": k or "Ko'rsatilmagan", "users": n, "learners": 0, "enrolled": 0, "completed": 0,
                         "completion_rate": 0, "avg_score": None})
    rows.sort(key=lambda x: (-x["enrolled"], str(x["key"])))
    return rows


@router.get("/analytics/summary")
def analytics_summary(user: User = Depends(staff), db: Session = Depends(get_db)):
    total_users = db.scalar(select(func.count()).select_from(User).where(User.role == Role.LEARNER))
    enrollments = db.scalar(select(func.count()).select_from(Enrollment))
    completed = db.scalar(select(func.count()).select_from(Enrollment).where(Enrollment.completed_at.is_not(None)))
    avg_score = db.scalar(select(func.avg(QuizAttempt.score_percent)).where(QuizAttempt.finished_at.is_not(None)))
    certs = db.scalar(select(func.count()).select_from(Certificate))
    pending = db.scalar(select(func.count()).select_from(Assignment).where(Assignment.status == "submitted"))

    day = func.date_trunc("day", User.created_at)
    signups = [{"date": d.date().isoformat(), "count": n} for d, n in db.execute(
        select(day, func.count()).where(User.role == Role.LEARNER).group_by(day).order_by(day).limit(90))]
    cday = func.date_trunc("day", Certificate.issued_at)
    cert_series = [{"date": d.date().isoformat(), "count": n} for d, n in db.execute(
        select(cday, func.count()).group_by(cday).order_by(cday).limit(90))]

    per_course = []
    for c in db.scalars(select(Course).order_by(Course.id)):
        e = db.scalar(select(func.count()).select_from(Enrollment).where(Enrollment.course_id == c.id))
        done = db.scalar(select(func.count()).select_from(Enrollment).where(
            Enrollment.course_id == c.id, Enrollment.completed_at.is_not(None)))
        avg = db.scalar(select(func.avg(QuizAttempt.score_percent)).join(Quiz).where(
            Quiz.course_id == c.id, QuizAttempt.finished_at.is_not(None)))
        per_course.append({"course_id": c.id, "title": c.title, "is_published": c.is_published, "enrolled": e,
                           "completed": done, "completion_rate": round(done / e * 100, 1) if e else 0,
                           "avg_score": round(avg, 1) if avg is not None else None})
    return {
        "total_users": total_users, "enrollments": enrollments, "completed": completed,
        "completion_rate": round(completed / enrollments * 100, 1) if enrollments else 0,
        "avg_score": round(avg_score, 1) if avg_score is not None else None, "certificates": certs,
        "pending_assignments": pending, "signups": signups, "certificates_series": cert_series,
        "courses": per_course,
    }


@router.get("/analytics/breakdown")
def analytics_breakdown(group_by: str = "region", course_id: int | None = None, _: User = Depends(staff),
                        db: Session = Depends(get_db)):
    return _analytics_rows(db, group_by, course_id)


@router.get("/analytics/export")
def analytics_export(fmt: str = Query(default="xlsx", pattern="^(xlsx|csv)$"), course_id: int | None = None,
                     _: User = Depends(staff), db: Session = Depends(get_db)):
    """Per-learner progress report (one row per enrollment)."""
    stmt = select(Enrollment, User, Course).join(User, User.id == Enrollment.user_id).join(Course, Course.id == Enrollment.course_id)
    if course_id:
        stmt = stmt.where(Course.id == course_id)
    header = ["F.I.Sh.", "Telefon", "Email", "Hudud", "Maktab", "Fan", "Kurs", "Yozilgan sana", "Darslar (bajarilgan)",
              "Darslar (jami)", "Progress %", "Eng yaxshi yakuniy ball", "Sertifikat", "Tugatgan sana"]
    rows = []
    for e, u, c in db.execute(stmt.order_by(Course.id, User.full_name)):
        tree = load_course_tree(db, c.id)
        st = compute_course_state(db, tree, u.id)
        best = max((q.best_score or 0 for q in st.final_quizzes), default=None)
        serial = db.scalar(select(Certificate.serial_number).where(Certificate.user_id == u.id, Certificate.course_id == c.id))
        rows.append([u.full_name, u.phone or "", u.email or "", u.region or "", u.school or "", u.subject or "", c.title,
                     e.enrolled_at.strftime("%Y-%m-%d"), st.lessons_completed, st.lessons_total, st.percent,
                     best if best is not None else "", serial or "",
                     e.completed_at.strftime("%Y-%m-%d") if e.completed_at else ""])
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    if fmt == "csv":
        buf = io.StringIO()
        w = csv.writer(buf)
        w.writerow(header)
        w.writerows(rows)
        data = ("﻿" + buf.getvalue()).encode("utf-8")
        return StreamingResponse(io.BytesIO(data), media_type="text/csv",
                                 headers={"Content-Disposition": f"attachment; filename=hisobot-{stamp}.csv"})
    from openpyxl import Workbook
    from openpyxl.styles import Font, PatternFill

    wb = Workbook()
    ws = wb.active
    ws.title = "O'zlashtirish"
    ws.append(header)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="1E40AF")
    for r in rows:
        ws.append(r)
    for col in ws.columns:
        ws.column_dimensions[col[0].column_letter].width = min(40, max(10, max(len(str(c.value or "")) for c in col) + 2))
    ws.freeze_panes = "A2"
    summary = wb.create_sheet("Hududlar")
    summary.append(["Hudud", "Foydalanuvchilar", "Yozilishlar", "Tugatganlar", "Tugatish %", "O'rtacha ball"])
    for r in _analytics_rows(db, "region", course_id):
        summary.append([r["key"], r["users"], r["enrolled"], r["completed"], r["completion_rate"], r["avg_score"]])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                             headers={"Content-Disposition": f"attachment; filename=hisobot-{stamp}.xlsx"})
