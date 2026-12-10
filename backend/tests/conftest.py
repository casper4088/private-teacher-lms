import os
import tempfile

os.environ.setdefault("DATABASE_URL", "postgresql+psycopg://postgres@localhost:5432/lms_test")
os.environ["STORAGE_BACKEND"] = "local"
os.environ["LOCAL_STORAGE_DIR"] = tempfile.mkdtemp(prefix="lms-test-")
os.environ["CELERY_EAGER"] = "true"
os.environ["SECRET_KEY"] = "test-secret-key-that-is-long-enough-for-hs256"
os.environ["REDIS_URL"] = os.environ.get("TEST_REDIS_URL", "redis://localhost:6399/0")  # unreachable -> memory fallback
os.environ["RATE_LIMIT_LOGIN"] = "1000"
os.environ["PUBLIC_API_URL"] = "http://testserver"

from datetime import datetime, timedelta, timezone  # noqa: E402

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.core.database import Base, SessionLocal, engine  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.services import cache, learning  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def schema():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    yield


@pytest.fixture(autouse=True)
def clean_db():
    tables = ", ".join(f'"{t.name}"' for t in reversed(Base.metadata.sorted_tables))
    with engine.begin() as conn:
        conn.execute(text(f"TRUNCATE {tables} RESTART IDENTITY CASCADE"))
        conn.execute(text("ALTER SEQUENCE certificate_serial_seq RESTART WITH 1"))
    cache.reset_memory_counters()
    yield


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def db():
    with SessionLocal() as s:
        yield s


class Clock:
    """Controls the time seen by the heartbeat anti-skip logic."""

    def __init__(self):
        self.t = datetime(2026, 1, 1, 9, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.t

    def advance(self, seconds: float):
        self.t += timedelta(seconds=seconds)


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(learning, "now", c)
    return c


def make_user(db, role="learner", email=None, password="secret123", **kw) -> User:
    u = User(full_name=kw.pop("full_name", f"{role.title()} User"), email=email or f"{role}@example.com",
             password_hash=hash_password(password), role=role, **kw)
    db.add(u)
    db.commit()
    return u


def login(client, email, password="secret123") -> dict:
    r = client.post("/api/v1/auth/login", json={"login": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture
def admin_h(client, db):
    make_user(db, "admin", "admin@example.com")
    return login(client, "admin@example.com")


@pytest.fixture
def trainer_h(client, db):
    make_user(db, "trainer", "trainer@example.com")
    return login(client, "trainer@example.com")


@pytest.fixture
def learner_h(client, db):
    make_user(db, "learner", "learner@example.com", region="Toshkent", school="12-maktab", subject="Matematika")
    return login(client, "learner@example.com")
