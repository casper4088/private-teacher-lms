API = "/api/v1"


def build_course(client, admin_h, *, lessons_per_module=(2, 1), duration=100, with_module_quiz=True, sequential=True):
    """Creates and publishes a course. Returns dict with ids."""
    r = client.post(f"{API}/admin/courses", headers=admin_h, json={
        "title": "Raqamli pedagogika", "description": "Kurs", "hours_count": 36, "sequential": sequential,
    })
    assert r.status_code == 201, r.text
    course = r.json()
    modules, lessons = [], []
    for mi, n in enumerate(lessons_per_module):
        m = client.post(f"{API}/admin/courses/{course['id']}/modules", headers=admin_h, json={"title": f"Modul {mi + 1}"}).json()
        modules.append(m["id"])
        for li in range(n):
            l = client.post(f"{API}/admin/modules/{m['id']}/lessons", headers=admin_h, json={
                "title": f"Dars {mi + 1}.{li + 1}", "duration_sec": duration,
            }).json()
            lessons.append(l["id"])
    quizzes = {}
    if with_module_quiz:
        q = client.post(f"{API}/admin/courses/{course['id']}/quizzes", headers=admin_h, json={
            "title": "1-modul testi", "module_id": modules[0], "pass_score": 50, "max_attempts": 3,
        }).json()
        add_single(client, admin_h, q["id"], "2+2?", "b")
        quizzes["module"] = q["id"]
    f = client.post(f"{API}/admin/courses/{course['id']}/quizzes", headers=admin_h, json={
        "title": "Yakuniy imtihon", "is_final": True, "pass_score": 60, "max_attempts": 3, "time_limit_min": 30,
    }).json()
    add_single(client, admin_h, f["id"], "Poytaxt?", "a")
    add_multiple(client, admin_h, f["id"])
    quizzes["final"] = f["id"]
    r = client.post(f"{API}/admin/courses/{course['id']}/publish", headers=admin_h)
    assert r.status_code == 200, r.text
    return {"course": course, "modules": modules, "lessons": lessons, "quizzes": quizzes}


def add_single(client, h, quiz_id, text, correct):
    r = client.post(f"{API}/admin/quizzes/{quiz_id}/questions", headers=h, json={
        "text": text, "question_type": "single",
        "options": [{"id": "a", "text": "A"}, {"id": "b", "text": "B"}, {"id": "c", "text": "C"}],
        "correct_answer": correct,
    })
    assert r.status_code == 201, r.text
    return r.json()


def add_multiple(client, h, quiz_id):
    r = client.post(f"{API}/admin/quizzes/{quiz_id}/questions", headers=h, json={
        "text": "Juft sonlar?", "question_type": "multiple", "points": 2,
        "options": [{"id": "x", "text": "2"}, {"id": "y", "text": "3"}, {"id": "z", "text": "4"}],
        "correct_answer": ["x", "z"],
    })
    assert r.status_code == 201, r.text
    return r.json()


def watch_fully(client, h, lesson_id, clock, duration=100, step=10):
    """Simulate honest playback with heartbeats every `step` seconds."""
    t = 0
    last = None
    while t < duration:
        end = min(duration, t + step)
        clock.advance(step)
        last = client.post(f"{API}/lessons/{lesson_id}/heartbeat", headers=h,
                           json={"start_sec": t, "end_sec": end, "position_sec": end})
        assert last.status_code == 200, last.text
        t = end
    return last.json()


def correct_answers(start_payload):
    """Answers for questions built by add_single/add_multiple helpers (by text)."""
    key = {"2+2?": "b", "Poytaxt?": "a", "Juft sonlar?": ["x", "z"]}
    return {str(q["id"]): key[q["text"]] for q in start_payload["questions"]}
