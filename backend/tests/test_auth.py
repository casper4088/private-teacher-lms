from tests.helpers import API


def test_register_login_me_and_update(client):
    r = client.post(f"{API}/auth/register", json={
        "full_name": "Aziza Karimova", "phone": "90 123 45 67", "password": "parol123", "region": "Samarqand",
    })
    assert r.status_code == 201, r.text
    # phone is normalized and can be used to log in with any formatting
    r = client.post(f"{API}/auth/login", json={"login": "+998901234567", "password": "parol123"})
    assert r.status_code == 200
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    me = client.get(f"{API}/auth/me", headers=h).json()
    assert me["phone"] == "+998901234567" and me["role"] == "learner"

    r = client.patch(f"{API}/auth/me", headers=h, json={"school": "5-maktab", "subject": "Fizika"})
    assert r.json()["school"] == "5-maktab"

    refresh = client.post(f"{API}/auth/login", json={"login": "901234567", "password": "parol123"}).json()["refresh_token"]
    r = client.post(f"{API}/auth/refresh", json={"refresh_token": refresh})
    assert r.status_code == 200 and r.json()["access_token"]


def test_register_requires_contact_and_unique(client):
    r = client.post(f"{API}/auth/register", json={"full_name": "Ali Valiyev", "password": "parol123"})
    assert r.status_code == 422
    body = {"full_name": "Ali Valiyev", "email": "ali@example.com", "password": "parol123"}
    assert client.post(f"{API}/auth/register", json=body).status_code == 201
    assert client.post(f"{API}/auth/register", json=body).status_code == 409


def test_wrong_password_and_rbac(client, learner_h):
    r = client.post(f"{API}/auth/login", json={"login": "learner@example.com", "password": "bad"})
    assert r.status_code == 401
    assert client.get(f"{API}/admin/users", headers=learner_h).status_code == 403
    assert client.post(f"{API}/admin/courses", headers=learner_h, json={"title": "Hack"}).status_code == 403
    assert client.get(f"{API}/auth/me").status_code == 401


def test_login_rate_limit(client, db, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "rate_limit_login", 3)
    codes = [client.post(f"{API}/auth/login", json={"login": "x@example.com", "password": "y"}).status_code
             for _ in range(5)]
    assert codes[:3] == [401, 401, 401] and codes[-1] == 429


def test_trainer_only_edits_own_courses(client, db, trainer_h, admin_h):
    from tests.conftest import make_user, login

    make_user(db, "trainer", "other@example.com")
    other_h = login(client, "other@example.com")
    c = client.post(f"{API}/admin/courses", headers=trainer_h, json={"title": "Trener kursi"}).json()
    assert client.patch(f"{API}/admin/courses/{c['id']}", headers=other_h, json={"title": "X"}).status_code == 403
    assert client.patch(f"{API}/admin/courses/{c['id']}", headers=trainer_h, json={"title": "Yangi nom"}).status_code == 200
    # only admins publish
    assert client.post(f"{API}/admin/courses/{c['id']}/publish", headers=trainer_h).status_code == 403
    assert client.post(f"{API}/admin/courses/{c['id']}/publish", headers=admin_h).status_code == 200
