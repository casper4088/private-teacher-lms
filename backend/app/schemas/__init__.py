from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- auth / users

def _normalize_phone(v: str | None) -> str | None:
    if v is None:
        return None
    digits = "".join(ch for ch in v if ch.isdigit())
    if not digits:
        return None
    if len(digits) == 9:  # local Uzbek number
        digits = "998" + digits
    if len(digits) < 9 or len(digits) > 15:
        raise ValueError("Telefon raqam noto'g'ri")
    return "+" + digits


class RegisterIn(BaseModel):
    full_name: str = Field(min_length=3, max_length=255)
    phone: str | None = None
    email: EmailStr | None = None
    password: str = Field(min_length=6, max_length=128)
    region: str | None = None
    school: str | None = None
    subject: str | None = None

    _phone = field_validator("phone")(lambda cls, v: _normalize_phone(v))

    @model_validator(mode="after")
    def _need_contact(self):
        if not self.phone and not self.email:
            raise ValueError("Telefon raqam yoki email kiriting")
        return self


class LoginIn(BaseModel):
    login: str  # phone or email
    password: str


class TokenPair(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class RefreshIn(BaseModel):
    refresh_token: str


class TelegramAuthIn(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: int
    auth_date: int
    hash: str
    first_name: str | None = None
    last_name: str | None = None
    username: str | None = None
    photo_url: str | None = None


class UserOut(ORM):
    id: int
    full_name: str
    phone: str | None
    email: str | None
    role: str
    region: str | None
    school: str | None
    subject: str | None
    telegram_linked: bool = False
    points: int
    is_active: bool
    created_at: datetime

    @model_validator(mode="before")
    @classmethod
    def _tg(cls, data: Any):
        if hasattr(data, "telegram_id"):
            return {**{c: getattr(data, c) for c in cls.model_fields if hasattr(data, c)}, "telegram_linked": bool(data.telegram_id)}
        return data


class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=3, max_length=255)
    region: str | None = None
    school: str | None = None
    subject: str | None = None
    email: EmailStr | None = None
    phone: str | None = None
    password: str | None = Field(default=None, min_length=6, max_length=128)

    _phone = field_validator("phone")(lambda cls, v: _normalize_phone(v))


class AdminUserUpdate(ProfileUpdate):
    role: str | None = None
    is_active: bool | None = None


class AdminUserCreate(RegisterIn):
    role: str = "learner"


class BadgeOut(BaseModel):
    code: str
    title: str
    description: str
    awarded_at: datetime


class NotificationOut(ORM):
    id: int
    title: str
    body: str
    link: str | None
    is_read: bool
    created_at: datetime


# ---------------------------------------------------------------- courses

class CourseIn(BaseModel):
    title: str = Field(min_length=3, max_length=255)
    slug: str | None = Field(default=None, max_length=255)
    description: str = ""
    thumbnail_url: str | None = None
    hours_count: int = Field(default=0, ge=0)
    pass_score: int = Field(default=70, ge=0, le=100)
    is_open: bool = True
    sequential: bool = True


class CourseUpdate(BaseModel):
    title: str | None = None
    slug: str | None = None
    description: str | None = None
    thumbnail_url: str | None = None
    hours_count: int | None = Field(default=None, ge=0)
    pass_score: int | None = Field(default=None, ge=0, le=100)
    is_open: bool | None = None
    sequential: bool | None = None
    author_id: int | None = None


class CourseCard(ORM):
    id: int
    title: str
    slug: str
    description: str
    thumbnail_url: str | None
    hours_count: int
    pass_score: int
    is_published: bool
    is_open: bool
    sequential: bool
    author_name: str | None = None
    lessons_count: int = 0
    enrolled: bool = False
    progress_percent: float | None = None


class ModuleIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    order_index: int | None = None


class LessonIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    description: str = ""
    order_index: int | None = None
    min_watch_percent: int = Field(default=85, ge=1, le=100)
    is_locked_by_prev: bool = True
    duration_sec: int | None = Field(default=None, ge=0)
    has_assignment: bool = False
    assignment_task: str | None = None
    assignment_due_at: datetime | None = None


class LessonUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    module_id: int | None = None
    min_watch_percent: int | None = Field(default=None, ge=1, le=100)
    is_locked_by_prev: bool | None = None
    duration_sec: int | None = Field(default=None, ge=0)
    has_assignment: bool | None = None
    assignment_task: str | None = None
    assignment_due_at: datetime | None = None


class ReorderIn(BaseModel):
    """Full new structure after drag-and-drop: modules in order, each with its lessons in order."""

    modules: list["ReorderModule"]


class ReorderModule(BaseModel):
    id: int
    lesson_ids: list[int] = []


class MaterialOut(ORM):
    id: int
    title: str
    file_type: str
    size_bytes: int
    download_url: str | None = None


class LessonBrief(BaseModel):
    id: int
    title: str
    order_index: int
    duration_sec: int
    locked: bool
    completed: bool
    watch_percent: float
    has_assignment: bool
    video_status: str


class QuizBrief(BaseModel):
    id: int
    title: str
    is_final: bool
    locked: bool
    passed: bool
    best_score: float | None
    attempts_used: int
    max_attempts: int | None
    time_limit_min: int | None
    pass_score: int
    questions_count: int


class ModuleOut(BaseModel):
    id: int
    title: str
    order_index: int
    lessons: list[LessonBrief]
    quizzes: list[QuizBrief]


class CourseDetail(CourseCard):
    modules: list[ModuleOut] = []
    final_quizzes: list[QuizBrief] = []
    lessons_completed: int = 0
    next_lesson_id: int | None = None
    certificate_id: int | None = None


class LessonDetail(BaseModel):
    id: int
    title: str
    description: str
    course_id: int
    course_slug: str
    course_title: str
    module_id: int
    module_title: str
    duration_sec: int
    min_watch_percent: int
    video_status: str
    hls_url: str | None
    heartbeat_interval_sec: int
    materials: list[MaterialOut]
    progress: "ProgressOut"
    prev_lesson_id: int | None
    next_lesson_id: int | None
    next_locked: bool
    has_assignment: bool
    assignment_task: str | None
    assignment_due_at: datetime | None
    assignment: "AssignmentOut | None" = None


class HeartbeatIn(BaseModel):
    start_sec: float = Field(ge=0)
    end_sec: float = Field(ge=0)
    position_sec: float = Field(ge=0)
    playback_rate: float = Field(default=1.0, gt=0, le=4)


class ProgressOut(BaseModel):
    last_position_sec: int = 0
    watched_seconds: int = 0
    watch_percent: float = 0
    is_completed: bool = False
    completed_at: datetime | None = None


class HeartbeatOut(ProgressOut):
    accepted_seconds: float
    just_completed: bool
    certificate_id: int | None = None


class NoteIn(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    position_sec: int | None = None


class NoteOut(ORM):
    id: int
    text: str
    position_sec: int | None
    created_at: datetime


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=3000)
    parent_id: int | None = None


class CommentOut(BaseModel):
    id: int
    text: str
    parent_id: int | None
    user_name: str
    user_role: str
    created_at: datetime


class MaterialIn(BaseModel):
    title: str


# ---------------------------------------------------------------- quizzes

class QuizIn(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    module_id: int | None = None
    is_final: bool = False
    time_limit_min: int | None = Field(default=None, ge=1)
    pass_score: int = Field(default=70, ge=0, le=100)
    max_attempts: int | None = Field(default=3, ge=1)
    questions_per_attempt: int | None = Field(default=None, ge=1)
    show_answers: bool = False


class QuizUpdate(BaseModel):
    title: str | None = None
    module_id: int | None = None
    is_final: bool | None = None
    time_limit_min: int | None = None
    pass_score: int | None = Field(default=None, ge=0, le=100)
    max_attempts: int | None = None
    questions_per_attempt: int | None = None
    show_answers: bool | None = None


class QuestionIn(BaseModel):
    text: str = Field(min_length=1)
    question_type: str = "single"
    options: list[dict[str, Any]] | dict[str, Any]
    correct_answer: Any
    points: int = Field(default=1, ge=1, le=100)


class QuestionAdminOut(ORM):
    id: int
    text: str
    question_type: str
    options_json: Any
    correct_answer_json: Any
    points: int


class QuizAdminOut(ORM):
    id: int
    course_id: int
    module_id: int | None
    title: str
    is_final: bool
    time_limit_min: int | None
    pass_score: int
    max_attempts: int | None
    questions_per_attempt: int | None
    show_answers: bool
    questions: list[QuestionAdminOut] = []


class AttemptStartOut(BaseModel):
    attempt_id: int
    quiz_id: int
    quiz_title: str
    started_at: datetime
    deadline_at: datetime | None
    server_time: datetime
    attempts_used: int
    max_attempts: int | None
    questions: list[dict[str, Any]]


class SubmitIn(BaseModel):
    # question_id (as string) -> answer ("a" | ["a","b"] | {"l1": "r2"})
    answers: dict[str, Any] = {}


class AttemptResult(BaseModel):
    attempt_id: int
    score_percent: float
    passed: bool
    pass_score: int
    auto_finished: bool
    attempts_used: int
    attempts_left: int | None
    details: list[dict[str, Any]] | None = None
    certificate_id: int | None = None


# ---------------------------------------------------------------- assignments

class AssignmentOut(ORM):
    id: int
    lesson_id: int
    file_name: str
    comment: str | None
    grade: int | None
    feedback: str | None
    status: str
    created_at: datetime
    reviewed_at: datetime | None
    download_url: str | None = None


class AssignmentReviewItem(AssignmentOut):
    user_id: int
    user_name: str
    lesson_title: str
    course_title: str


class GradeIn(BaseModel):
    grade: int = Field(ge=0, le=100)
    feedback: str | None = None
    status: str = "graded"  # graded | returned


# ---------------------------------------------------------------- certificates

class CertificateOut(BaseModel):
    id: int
    serial_number: str
    verify_uuid: UUID
    verify_url: str
    course_id: int
    course_title: str
    hours_count: int
    final_score: float
    issued_at: datetime
    pdf_ready: bool
    status: str


class VerifyOut(BaseModel):
    valid: bool
    status: str
    serial_number: str
    full_name: str
    course_title: str
    hours_count: int
    final_score: float
    issued_at: datetime
    organization: str


class CertSettingsIn(BaseModel):
    serial_prefix: str | None = Field(default=None, pattern=r"^[A-Z0-9]{1,10}$")
    organization_name: str | None = None
    signer_name: str | None = None
    signer_title: str | None = None
    extra_text: str | None = None


class CertSettingsOut(ORM):
    serial_prefix: str
    organization_name: str
    signer_name: str
    signer_title: str
    extra_text: str | None
    has_signature: bool = False
    has_seal: bool = False


# ---------------------------------------------------------------- groups / analytics

class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str | None = None


class GroupOut(BaseModel):
    id: int
    name: str
    description: str | None
    members_count: int
    course_ids: list[int]


class GroupMembersIn(BaseModel):
    user_ids: list[int]


class ImportResult(BaseModel):
    created: int
    updated: int
    skipped: int
    errors: list[str]


ReorderIn.model_rebuild()
LessonDetail.model_rebuild()
