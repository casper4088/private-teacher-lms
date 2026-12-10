import random
from datetime import timedelta

from app.models import Question, Quiz
from app.services.quiz_engine import build_layout, grade, render_question
from tests.helpers import API, build_course


def test_matching_question_grading_and_validation(client, admin_h):
    ids = build_course(client, admin_h, with_module_quiz=False)
    qid = ids["quizzes"]["final"]
    bad = client.post(f"{API}/admin/quizzes/{qid}/questions", headers=admin_h, json={
        "text": "Mos", "question_type": "matching",
        "options": {"left": [{"id": "l1", "text": "A"}], "right": [{"id": "r1", "text": "1"}]},
        "correct_answer": {"l1": "rX"},
    })
    assert bad.status_code == 400
    ok = client.post(f"{API}/admin/quizzes/{qid}/questions", headers=admin_h, json={
        "text": "Moslashtiring", "question_type": "matching",
        "options": {"left": [{"id": "l1", "text": "Toshkent"}, {"id": "l2", "text": "Samarqand"}],
                    "right": [{"id": "r1", "text": "Poytaxt"}, {"id": "r2", "text": "Registon"}]},
        "correct_answer": {"l1": "r1", "l2": "r2"},
    })
    assert ok.status_code == 201

    q = Question(id=1, text="m", question_type="matching", points=1, options_json=ok.json()["options_json"],
                 correct_answer_json={"l1": "r1", "l2": "r2"})
    assert grade([q], {"1": {"l1": "r1", "l2": "r2"}})[0] == 100
    assert grade([q], {"1": {"l1": "r2", "l2": "r1"}})[0] == 0


def test_shuffle_changes_order_and_hides_answers():
    quiz = Quiz(id=1, title="t", questions_per_attempt=None)
    quiz.questions = [
        Question(id=i, text=f"q{i}", question_type="single", points=1,
                 options_json=[{"id": c, "text": c} for c in "abcd"], correct_answer_json="a")
        for i in range(1, 9)
    ]
    layouts = {tuple(x["question_id"] for x in build_layout(quiz, random.Random(s))) for s in range(10)}
    assert len(layouts) > 1
    item = build_layout(quiz, random.Random(1))[0]
    rendered = render_question(next(q for q in quiz.questions if q.id == item["question_id"]), item)
    assert [o["id"] for o in rendered["options"]] == item["option_order"]
    assert "correct" not in str(rendered)

    quiz.questions_per_attempt = 3
    assert len(build_layout(quiz)) == 3


def test_attempt_limit_and_resume(client, admin_h, learner_h):
    ids = build_course(client, admin_h, sequential=False, with_module_quiz=False)
    qid = ids["quizzes"]["final"]
    client.post(f"{API}/courses/{ids['course']['id']}/enroll", headers=learner_h)

    s1 = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
    # starting again while unfinished resumes the same attempt (no attempt burned)
    s1b = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
    assert s1b["attempt_id"] == s1["attempt_id"]
    # autosave
    assert client.put(f"{API}/quizzes/attempts/{s1['attempt_id']}/answers", headers=learner_h,
                      json={"answers": {"1": "c"}}).status_code == 200

    for i in range(3):
        s = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
        r = client.post(f"{API}/quizzes/attempts/{s['attempt_id']}/submit", headers=learner_h, json={"answers": {}})
        assert r.status_code == 200 and not r.json()["passed"]
        # double submit rejected
        assert client.post(f"{API}/quizzes/attempts/{s['attempt_id']}/submit", headers=learner_h,
                           json={"answers": {}}).status_code == 409
    assert client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).status_code == 403


def test_timer_expiry_auto_finishes_with_saved_answers(client, admin_h, learner_h, db):
    from app.models import QuizAttempt

    ids = build_course(client, admin_h, sequential=False, with_module_quiz=False)
    qid = ids["quizzes"]["final"]
    client.post(f"{API}/courses/{ids['course']['id']}/enroll", headers=learner_h)
    s = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
    assert s["deadline_at"]
    single = next(q for q in s["questions"] if q["question_type"] == "single")
    client.put(f"{API}/quizzes/attempts/{s['attempt_id']}/answers", headers=learner_h,
               json={"answers": {str(single["id"]): "a"}})

    # move the attempt 31 minutes into the past
    a = db.get(QuizAttempt, s["attempt_id"])
    a.started_at -= timedelta(minutes=31)
    a.deadline_at -= timedelta(minutes=31)
    db.commit()

    # late submit with "better" answers is ignored; saved answers are graded
    r = client.post(f"{API}/quizzes/attempts/{s['attempt_id']}/submit", headers=learner_h,
                    json={"answers": {str(q["id"]): "zzz" for q in s["questions"]}}).json()
    assert r["auto_finished"]
    assert r["score_percent"] == round(1 / 3 * 100, 2)  # single (1pt) right, multiple (2pt) unanswered


def test_show_answers_flag(client, admin_h, learner_h):
    ids = build_course(client, admin_h, sequential=False, with_module_quiz=False)
    qid = ids["quizzes"]["final"]
    client.post(f"{API}/courses/{ids['course']['id']}/enroll", headers=learner_h)
    s = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
    r = client.post(f"{API}/quizzes/attempts/{s['attempt_id']}/submit", headers=learner_h, json={"answers": {}}).json()
    assert all("correct_answer" not in d for d in r["details"])
    client.patch(f"{API}/admin/quizzes/{qid}", headers=admin_h, json={"show_answers": True})
    s = client.post(f"{API}/quizzes/{qid}/start", headers=learner_h).json()
    r = client.post(f"{API}/quizzes/attempts/{s['attempt_id']}/submit", headers=learner_h, json={"answers": {}}).json()
    assert all("correct_answer" in d for d in r["details"])
