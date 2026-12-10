"""Create the first admin (and optionally demo content).

    python -m app.seed --admin-email admin@lms.uz --admin-password 'StrongPass!' [--demo] [--demo-video]
"""

import argparse
import subprocess
import tempfile
from pathlib import Path

from sqlalchemy import select

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import Course, Lesson, Module, Question, Quiz, User
from app.services.cert_generator import get_cert_settings


def ensure_user(db, email, password, role, name):
    u = db.scalar(select(User).where(User.email == email))
    if u is None:
        u = User(email=email, full_name=name, role=role, password_hash=hash_password(password))
        db.add(u)
        db.flush()
        print(f"+ {role}: {email}")
    return u


def demo_video(lesson: Lesson, seconds: int = 60) -> None:
    from app.services.storage import get_storage
    from app.services.video_hls import process_lesson_video

    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / "demo.mp4"
        subprocess.run([
            "ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=25",
            "-f", "lavfi", "-i", "sine=frequency=330", "-t", str(seconds), "-c:v", "libx264",
            "-pix_fmt", "yuv420p", "-c:a", "aac", str(src),
        ], check=True)
        key = f"sources/lesson-{lesson.id}/demo.mp4"
        get_storage().put_file(key, src, "video/mp4")
        lesson.video_source_key = key
        master, duration = process_lesson_video(key, lesson.id)
        lesson.video_hls_url, lesson.duration_sec, lesson.video_status = master, duration, "ready"


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--admin-email", required=True)
    p.add_argument("--admin-password", required=True)
    p.add_argument("--demo", action="store_true", help="demo trainer, learner and a published course")
    p.add_argument("--demo-video", action="store_true", help="also generate test videos with FFmpeg")
    a = p.parse_args()

    with SessionLocal() as db:
        admin = ensure_user(db, a.admin_email.lower(), a.admin_password, "admin", "Administrator")
        get_cert_settings(db)
        if a.demo and db.scalar(select(Course).where(Course.slug == "raqamli-pedagogika")) is None:
            trainer = ensure_user(db, "trainer@demo.uz", "demo1234", "trainer", "Metodist Trener")
            learner = ensure_user(db, "teacher@demo.uz", "demo1234", "learner", "Karimova Aziza")
            learner.region, learner.school, learner.subject = "Toshkent shahri", "110-maktab", "Matematika"
            course = Course(title="Raqamli pedagogika asoslari", slug="raqamli-pedagogika", hours_count=36,
                            description="Zamonaviy dars, raqamli vositalar va baholash usullari bo'yicha amaliy kurs.",
                            author_id=trainer.id, is_published=True, pass_score=70)
            db.add(course)
            db.flush()
            titles = [("Kirish", ["Raqamli savodxonlik", "Onlayn xavfsizlik"]),
                      ("Amaliyot", ["Interaktiv dars rejasi"])]
            lessons = []
            for mi, (mt, lts) in enumerate(titles):
                m = Module(course_id=course.id, title=mt, order_index=mi)
                db.add(m)
                db.flush()
                for li, lt in enumerate(lts):
                    l = Lesson(module_id=m.id, title=lt, order_index=li, duration_sec=60,
                               description=f"«{lt}» mavzusidagi videodars.")
                    db.add(l)
                    lessons.append(l)
                if mi == 0:
                    q = Quiz(course_id=course.id, module_id=m.id, title="1-modul testi", pass_score=60, max_attempts=3)
                    db.add(q)
                    db.flush()
                    db.add(Question(quiz_id=q.id, text="Kuchli parol qanday bo'ladi?", question_type="single",
                                    options_json=[{"id": "a", "text": "123456"}, {"id": "b", "text": "Harf, raqam va belgilar aralash, 12+ belgi"},
                                                  {"id": "c", "text": "Tug'ilgan sana"}], correct_answer_json="b"))
            lessons[-1].has_assignment = True
            lessons[-1].assignment_task = "Interaktiv dars ishlanmasini (DOCX yoki PDF) yuklang."
            final = Quiz(course_id=course.id, title="Yakuniy imtihon", is_final=True, pass_score=70, max_attempts=3,
                         time_limit_min=20)
            db.add(final)
            db.flush()
            db.add_all([
                Question(quiz_id=final.id, text="Qaysilar raqamli baholash vositalari?", question_type="multiple", points=2,
                         options_json=[{"id": "a", "text": "Google Forms"}, {"id": "b", "text": "Kahoot"},
                                       {"id": "c", "text": "Bo'r va doska"}], correct_answer_json=["a", "b"]),
                Question(quiz_id=final.id, text="Moslashtiring", question_type="matching", points=2,
                         options_json={"left": [{"id": "l1", "text": "LMS"}, {"id": "l2", "text": "HLS"}],
                                       "right": [{"id": "r1", "text": "O'quv boshqaruv tizimi"},
                                                 {"id": "r2", "text": "Adaptiv video oqimi"}]},
                         correct_answer_json={"l1": "r1", "l2": "r2"}),
                Question(quiz_id=final.id, text="Darsni o'zlashtirish uchun videoning kamida necha foizi ko'rilishi kerak?",
                         question_type="single", options_json=[{"id": "a", "text": "50%"}, {"id": "b", "text": "85%"},
                                                                {"id": "c", "text": "10%"}], correct_answer_json="b"),
            ])
            db.flush()
            if a.demo_video:
                for l in lessons:
                    print(f"  video -> {l.title}")
                    demo_video(l)
            print("+ demo course: raqamli-pedagogika")
        db.commit()
    print("Tayyor.")


if __name__ == "__main__":
    main()
