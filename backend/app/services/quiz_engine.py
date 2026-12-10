"""Quiz shuffling and grading."""

from __future__ import annotations

import random
from typing import Any

from app.models import Question, QuestionType, Quiz


def build_layout(quiz: Quiz, rng: random.Random | None = None) -> list[dict[str, Any]]:
    """Pick (optionally a random subset of) questions and shuffle questions and their options."""
    rng = rng or random.SystemRandom()
    questions = list(quiz.questions)
    rng.shuffle(questions)
    if quiz.questions_per_attempt and quiz.questions_per_attempt < len(questions):
        questions = questions[: quiz.questions_per_attempt]
    layout = []
    for q in questions:
        item: dict[str, Any] = {"question_id": q.id}
        if q.question_type == QuestionType.MATCHING:
            left = [o["id"] for o in q.options_json.get("left", [])]
            right = [o["id"] for o in q.options_json.get("right", [])]
            rng.shuffle(left)
            rng.shuffle(right)
            item["left_order"], item["right_order"] = left, right
        else:
            order = [o["id"] for o in q.options_json]
            rng.shuffle(order)
            item["option_order"] = order
        layout.append(item)
    return layout


def render_question(q: Question, item: dict[str, Any]) -> dict[str, Any]:
    """Question as served to the learner, without correct answers, in the attempt's shuffled order."""
    base = {"id": q.id, "text": q.text, "question_type": q.question_type, "points": q.points}
    if q.question_type == QuestionType.MATCHING:
        left = {o["id"]: o for o in q.options_json.get("left", [])}
        right = {o["id"]: o for o in q.options_json.get("right", [])}
        base["left"] = [left[i] for i in item["left_order"] if i in left]
        base["right"] = [right[i] for i in item["right_order"] if i in right]
        base["options"] = []
    else:
        opts = {o["id"]: o for o in q.options_json}
        base["options"] = [opts[i] for i in item["option_order"] if i in opts]
    return base


def is_correct(q: Question, answer: Any) -> bool:
    correct = q.correct_answer_json
    if answer is None:
        return False
    if q.question_type == QuestionType.SINGLE:
        return str(answer) == str(correct)
    if q.question_type == QuestionType.MULTIPLE:
        if not isinstance(answer, list):
            return False
        return {str(a) for a in answer} == {str(c) for c in correct}
    if q.question_type == QuestionType.MATCHING:
        if not isinstance(answer, dict):
            return False
        return {str(k): str(v) for k, v in answer.items()} == {str(k): str(v) for k, v in correct.items()}
    return False


def grade(questions: list[Question], answers: dict[str, Any]) -> tuple[float, list[dict[str, Any]]]:
    total = sum(q.points for q in questions) or 1
    earned = 0
    details = []
    for q in questions:
        ans = answers.get(str(q.id))
        ok = is_correct(q, ans)
        if ok:
            earned += q.points
        details.append({"question_id": q.id, "correct": ok, "answer": ans})
    return round(earned / total * 100, 2), details


def validate_question_payload(question_type: str, options: Any, correct: Any) -> None:
    if question_type not in QuestionType.ALL:
        raise ValueError("Noma'lum savol turi")
    if question_type == QuestionType.MATCHING:
        if not isinstance(options, dict) or not options.get("left") or not options.get("right"):
            raise ValueError("Moslashtirish savolida left va right ro'yxatlari bo'lishi kerak")
        left = {o["id"] for o in options["left"]}
        right = {o["id"] for o in options["right"]}
        if not isinstance(correct, dict) or set(correct) != left or not set(correct.values()) <= right:
            raise ValueError("To'g'ri javob har bir chap elementni o'ng elementga moslashi kerak")
        return
    if not isinstance(options, list) or len(options) < 2:
        raise ValueError("Kamida 2 ta javob varianti kerak")
    ids = {o["id"] for o in options}
    if len(ids) != len(options):
        raise ValueError("Variant id lari takrorlanmasligi kerak")
    if question_type == QuestionType.SINGLE:
        if correct not in ids:
            raise ValueError("To'g'ri javob variantlar ichida bo'lishi kerak")
    else:
        if not isinstance(correct, list) or not correct or not set(correct) <= ids:
            raise ValueError("Ko'p tanlovli savol uchun to'g'ri javoblar ro'yxati kerak")
