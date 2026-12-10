# Malaka: o‘qituvchilar malakasini oshirish platformasi (LMS)

O‘qituvchilar videodarslarni ko‘radi, modul testlari va yakuniy imtihonni topshiradi, kursni tugatgach seriya raqamli PDF sertifikat (QR kod bilan) avtomatik oladi. Trenerlar kurs tuzadi va topshiriqlarni baholaydi, administrator foydalanuvchilar, guruhlar, sertifikatlar va hududlar kesimidagi analitikani boshqaradi.

## Texnologiyalar

| Qatlam | Texnologiya |
|---|---|
| Frontend | Next.js 16, TypeScript, Tailwind CSS 4, hls.js, dnd-kit |
| Backend | FastAPI, SQLAlchemy 2, Alembic, Pydantic Settings |
| Ma’lumotlar bazasi | PostgreSQL 16 (sertifikat raqamlari uchun `SEQUENCE`) |
| Navbat va kesh | Redis + Celery (video transkod, sertifikat PDF, Telegram) |
| Fayllar | MinIO (S3), presigned URL; video FFmpeg orqali HLS 360p/720p/1080p |
| Sertifikat | WeasyPrint + qrcode, ochiq tekshiruv sahifasi `/verify/{uuid}` |
| Bildirishnomalar | Telegram bot (aiogram 3) |
| Deploy | Docker Compose, Nginx, Let’s Encrypt, kunlik `pg_dump` zaxira |

## Imkoniyatlar

- **Rollar:** tinglovchi, trener, administrator (RBAC, JWT access/refresh).
- **Video:** HLS adaptiv sifat (360p/720p/1080p), tezlik 0.75x–2x, oxirgi joydan davom ettirish.
- **Oldinga o‘tkazib yuborishdan himoya:** har 10 soniyada heartbeat, server ko‘rilgan oraliqlarni birlashtiradi; dars 85% ko‘rilganda yakunlanadi.
- **Ketma-ketlik:** keyingi dars oldingisi tugagach ochiladi (kurs bo‘yicha erkin rejimni yoqish mumkin); modul testi keyingi modulni ochadi; yakuniy imtihon hamma darslar va modul testlaridan keyin ochiladi.
- **Testlar:** bitta javob, bir nechta javob, moslashtirish; savol va variantlar aralashtiriladi; taymer, urinishlar soni, javoblarni avtomatik saqlash, savollar bankidan tasodifiy to‘plam.
- **Amaliy topshiriqlar:** fayl yuklash, trener 100 ballik tizimda baholaydi va izoh yozadi.
- **Sertifikat:** `PKM-2026-00001` formatidagi seriya raqami, QR kod, imzo va muhr rasmi, bekor qilish (revoke) va ochiq tekshiruv.
- **Admin:** Excel/CSV orqali ommaviy import (guruhlar avtomatik yaratiladi), guruhlarga kurs biriktirish, drag-and-drop bilan modul va darslarni tartiblash, analitika (hudud, maktab, fan kesimida) va Excel/CSV eksport.
- **Qo‘shimcha:** ballar va nishonlar, bildirishnomalar, dars bo‘yicha shaxsiy qaydlar va savol-javob, Telegram orqali kirish va xabarnomalar, PWA (telefonga o‘rnatish).
- **Xavfsizlik:** Argon2 parol xeshi, Redis rate limit (login, test topshirish), imzolangan fayl havolalari, production’da zaif `SECRET_KEY` bilan ishga tushmaydi.

## Tez ishga tushirish (Docker)

```bash
cp .env.example .env          # parollar va SECRET_KEY ni almashtiring (openssl rand -hex 32)
docker compose up -d --build
docker compose exec api python -m app.seed \
  --admin-email admin@example.uz --admin-password 'KuchliParol123' --demo --demo-video
```

- Sayt: http://localhost:3000
- API hujjatlari: http://localhost:8000/docs
- MinIO konsoli: http://localhost:9001

`--demo` demo kurs va akkauntlarni yaratadi: `trainer@demo.uz` va `teacher@demo.uz`, ikkalasining paroli `demo1234`. `--demo-video` darslarga FFmpeg bilan yaratilgan sinov videolarini qo‘yadi.

Telegram botni yoqish uchun `.env` da `TELEGRAM_BOT_TOKEN` va `TELEGRAM_BOT_USERNAME` ni to‘ldiring, keyin `docker compose --profile telegram up -d bot`.

## Lokal ishlab chiqish (Docker’siz)

Kerak bo‘ladi: Python 3.12+, Node.js 22, PostgreSQL 16, Redis, FFmpeg, WeasyPrint uchun Pango.

```bash
# Backend
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
export DATABASE_URL=postgresql+psycopg://postgres@localhost:5432/lms
export STORAGE_BACKEND=local CELERY_EAGER=true SECRET_KEY=$(openssl rand -hex 32)
alembic upgrade head
python -m app.seed --admin-email admin@demo.uz --admin-password admin1234 --demo --demo-video
uvicorn app.main:app --reload --port 8000

# Frontend
cd frontend
npm install
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1 npm run dev
```

`STORAGE_BACKEND=local` MinIO o‘rniga diskni ishlatadi, `CELERY_EAGER=true` vazifalarni worker’siz darhol bajaradi.

## Testlar

```bash
cd backend
createdb lms_test
pytest -q
```

20 ta integratsion test: avtorizatsiya va rollar, to‘liq o‘quv yo‘li (video, qulflar, testlar, sertifikat, tekshiruv, bekor qilish), test turlari va taymer, haqiqiy FFmpeg HLS transkod, import va eksport, sertifikat raqamlarining parallel so‘rovlarda takrorlanmasligi.

Frontend: `npm run lint`, `npx tsc --noEmit`, `npm run build`.

## Production deploy

```bash
cp .env.example .env   # DOMAIN, parollar, SECRET_KEY
DOMAIN=lms.domain.uz EMAIL=admin@domain.uz ./deploy/init-letsencrypt.sh
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec api python -m app.seed --admin-email ... --admin-password ...
```

Nginx `/api` ni backend’ga, `/lms-files/` ni MinIO’ga (presigned video va fayllar), qolganini frontend’ga yo‘naltiradi. `backup` servisi har kuni `pg_dump` oladi va 14 kunlik nusxalarni saqlaydi (`./backups`).

## Loyiha tuzilmasi

```
backend/
  app/api/        REST endpointlar (auth, courses, lessons, quizzes, certificates, admin)
  app/models/     SQLAlchemy modellari
  app/services/   video HLS, o‘quv mantiqi, test baholash, sertifikat, xabarnomalar
  app/tasks/      Celery vazifalari
  app/bot.py      Telegram bot
  alembic/        migratsiyalar
  templates/      sertifikat HTML shabloni
frontend/
  src/app/        sahifalar: (auth), (cabinet), courses, verify, admin
  src/components/ video pleyer, test, sertifikat kartasi, admin muharrirlari
deploy/           Nginx shabloni, Let’s Encrypt skripti
```

## Bosqichlar

| Bosqich | Holat |
|---|---|
| 1. Asos: auth, rollar, kurs/modul/dars, admin CRUD | ✓ |
| 2. Video: yuklash, HLS transkod, pleyer, heartbeat, progress | ✓ |
| 3. Testlar va amaliy topshiriqlar | ✓ |
| 4. Sertifikatlar va ochiq tekshiruv | ✓ |
| 5. Admin analitika, import/eksport, guruhlar | ✓ |
| 6. Telegram, gamifikatsiya, PWA, deploy | ✓ |
