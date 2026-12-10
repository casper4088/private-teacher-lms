import io
import re
import subprocess
import threading
from datetime import datetime

import pytest
from openpyxl import load_workbook

from app.core.database import SessionLocal
from app.models import Certificate
from app.services.cert_generator import format_serial
from tests.helpers import API, build_course


def _tiny_video(path, seconds=3, height=360):
    subprocess.run([
        "ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size={height * 16 // 9}x{height}:rate=24",
        "-f", "lavfi", "-i", "sine=frequency=440", "-t", str(seconds), "-c:v", "libx264", "-c:a", "aac",
        "-pix_fmt", "yuv420p", str(path),
    ], check=True)


@pytest.mark.skipif(subprocess.run(["which", "ffmpeg"], capture_output=True).returncode != 0, reason="ffmpeg missing")
def test_video_upload_transcodes_to_hls_and_streams_signed(client, admin_h, learner_h, tmp_path):
    ids = build_course(client, admin_h, sequential=False, with_module_quiz=False)
    lid = ids["lessons"][0]
    src = tmp_path / "lesson.mp4"
    _tiny_video(src, height=720)
    with open(src, "rb") as f:
        r = client.post(f"{API}/admin/lessons/{lid}/upload-video", headers=admin_h,
                        files={"file": ("lesson.mp4", f, "video/mp4")})
    assert r.status_code == 200, r.text
    info = client.get(f"{API}/admin/lessons/{lid}", headers=admin_h).json()
    assert info["video_status"] == "ready", info
    assert info["duration_sec"] == 3

    client.post(f"{API}/courses/{ids['course']['id']}/enroll", headers=learner_h)
    lesson = client.get(f"{API}/lessons/{lid}", headers=learner_h).json()
    master_url = lesson["hls_url"].replace("http://testserver", "")
    master = client.get(master_url).text
    assert "360p" in master and "720p" in master and "1080p" not in master  # no upscaling beyond source

    variant_url = next(l for l in master.splitlines() if l.startswith("http")).replace("http://testserver", "")
    variant = client.get(variant_url).text
    seg = next(l for l in variant.splitlines() if l.startswith("http"))
    assert "sig=" in seg and "exp=" in seg  # segments are signed, short-lived
    assert client.get(seg.replace("http://testserver", "")).status_code == 200
    # tampered signature is refused
    assert client.get(re.sub(r"sig=[0-9a-f]+", "sig=deadbeef", seg).replace("http://testserver", "")).status_code == 403
    # stream token for another lesson is refused
    other = master_url.replace(f"/lessons/{lid}/", f"/lessons/{ids['lessons'][1]}/")
    assert client.get(other).status_code == 403


def test_materials_and_assignment_review(client, admin_h, learner_h):
    ids = build_course(client, admin_h, sequential=False, with_module_quiz=False)
    lid = ids["lessons"][0]
    client.patch(f"{API}/admin/lessons/{lid}", headers=admin_h,
                 json={"has_assignment": True, "assignment_task": "Dars ishlanmasini yuklang"})
    m = client.post(f"{API}/admin/lessons/{lid}/materials", headers=admin_h, data={"title": "Taqdimot"},
                    files={"file": ("slides.pdf", b"%PDF-1.4 test", "application/pdf")})
    assert m.status_code == 201, m.text

    client.post(f"{API}/courses/{ids['course']['id']}/enroll", headers=learner_h)
    lesson = client.get(f"{API}/lessons/{lid}", headers=learner_h).json()
    assert lesson["materials"][0]["download_url"]
    assert client.get(lesson["materials"][0]["download_url"].replace("http://testserver", "")).content == b"%PDF-1.4 test"

    bad = client.post(f"{API}/lessons/{lid}/assignment", headers=learner_h, files={"file": ("x.exe", b"MZ", "application/octet-stream")})
    assert bad.status_code == 400
    r = client.post(f"{API}/lessons/{lid}/assignment", headers=learner_h, data={"comment": "Mana"},
                    files={"file": ("ishlanma.docx", b"docx-bytes", "application/octet-stream")})
    assert r.status_code == 201

    queue = client.get(f"{API}/admin/assignments", headers=admin_h).json()
    assert len(queue) == 1 and queue[0]["user_name"] == "Learner User"
    g = client.post(f"{API}/admin/assignments/{queue[0]['id']}/grade", headers=admin_h,
                    json={"grade": 92, "feedback": "Juda yaxshi"})
    assert g.status_code == 200 and g.json()["status"] == "graded"
    lesson = client.get(f"{API}/lessons/{lid}", headers=learner_h).json()
    assert lesson["assignment"]["grade"] == 92
    assert client.post(f"{API}/admin/assignments/{queue[0]['id']}/grade", headers=admin_h,
                       json={"grade": 101}).status_code == 422


def test_bulk_import_csv_and_xlsx_export(client, admin_h):
    csv_data = ("F.I.Sh.;Telefon;Hudud;Maktab;Fan;Guruh\n"
                "Olimov Bekzod;901112233;Andijon;3-maktab;Kimyo;Andijon-1\n"
                "Rahimova Dilnoza;+998 90 222 33 44;Andijon;7-maktab;Ingliz tili;Andijon-1\n"
                "Nomsiz;;;;;\n").encode()
    r = client.post(f"{API}/admin/users/import", headers=admin_h, files={"file": ("list.csv", csv_data, "text/csv")})
    assert r.status_code == 200, r.text
    res = r.json()
    assert res["created"] == 2 and res["skipped"] == 1
    # imported users can log in with the default password
    assert client.post(f"{API}/auth/login", json={"login": "901112233", "password": "12345678"}).status_code == 200
    # re-import updates instead of duplicating
    assert client.post(f"{API}/admin/users/import", headers=admin_h,
                       files={"file": ("list.csv", csv_data, "text/csv")}).json()["updated"] == 2
    groups = client.get(f"{API}/admin/groups", headers=admin_h).json()
    assert groups[0]["name"] == "Andijon-1" and groups[0]["members_count"] == 2

    build_course(client, admin_h)
    x = client.get(f"{API}/admin/analytics/export?fmt=xlsx", headers=admin_h)
    assert x.status_code == 200
    wb = load_workbook(io.BytesIO(x.content))
    assert wb.sheetnames == ["O'zlashtirish", "Hududlar"]
    c = client.get(f"{API}/admin/analytics/export?fmt=csv", headers=admin_h)
    assert c.text.lstrip("﻿").startswith("F.I.Sh.")
    s = client.get(f"{API}/admin/analytics/summary", headers=admin_h).json()
    assert s["total_users"] == 2
    b = client.get(f"{API}/admin/analytics/breakdown?group_by=region", headers=admin_h).json()
    assert b[0]["key"] == "Andijon" and b[0]["users"] == 2


def test_certificate_serials_are_unique_under_concurrency(client, admin_h, db):
    """Many learners finishing simultaneously must get distinct, gap-free serials from the SEQUENCE."""
    from app.models import certificate_serial_seq

    results = []

    def take():
        with SessionLocal() as s:
            results.append(s.execute(certificate_serial_seq.next_value()).scalar_one())
            s.commit()

    threads = [threading.Thread(target=take) for _ in range(40)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(results) == list(range(1, 41))
    assert format_serial("PKM", 2026, 1) == "PKM-2026-00001"
    assert format_serial("PKM", 2026, 123456) == "PKM-2026-123456"


def test_certificate_settings_and_preview(client, admin_h):
    r = client.patch(f"{API}/admin/certificates/settings", headers=admin_h,
                     json={"serial_prefix": "MO", "signer_name": "A. Karimov"})
    assert r.status_code == 200 and r.json()["serial_prefix"] == "MO"
    assert client.patch(f"{API}/admin/certificates/settings", headers=admin_h,
                        json={"serial_prefix": "bad prefix"}).status_code == 422
    pdf = client.get(f"{API}/admin/certificates/preview", headers=admin_h)
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
