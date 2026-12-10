"""Telegram bot (aiogram 3): links a chat to an LMS account and answers basic commands.

Run:  python -m app.bot
Users press "Telegram'ni ulash" in their profile -> t.me/<bot>?start=<code> -> the bot binds chat_id.
"""

import asyncio
import logging

from aiogram import Bot, Dispatcher
from aiogram.filters import Command, CommandObject, CommandStart
from aiogram.types import Message
from sqlalchemy import func, select

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import Certificate, Enrollment, User

dp = Dispatcher()


@dp.message(CommandStart())
async def start(message: Message, command: CommandObject):
    code = (command.args or "").strip()
    if not code:
        await message.answer(
            "Assalomu alaykum! Bu LMS platformaning rasmiy boti.\n"
            f"Akkauntingizni ulash uchun saytdagi profilingizda «Telegram'ni ulash» tugmasini bosing:\n{settings.public_site_url}/profile"
        )
        return
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.telegram_link_code == code))
        if user is None:
            await message.answer("Havola eskirgan yoki noto'g'ri. Profilingizdan yangi havola oling.")
            return
        other = db.scalar(select(User).where(User.telegram_id == message.chat.id, User.id != user.id))
        if other:
            other.telegram_id = None
        user.telegram_id = message.chat.id
        user.telegram_link_code = None
        db.commit()
        await message.answer(f"✅ {user.full_name}, akkauntingiz ulandi. Endi yangi darslar, test natijalari va "
                             "sertifikatlar haqida xabarlarni shu yerda olasiz.")


@dp.message(Command("me"))
async def me(message: Message):
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.telegram_id == message.chat.id))
        if user is None:
            await message.answer("Akkaunt ulanmagan. Saytdagi profilingizdan ulang.")
            return
        courses = db.scalar(select(func.count()).select_from(Enrollment).where(Enrollment.user_id == user.id))
        certs = db.scalar(select(func.count()).select_from(Certificate).where(Certificate.user_id == user.id))
        await message.answer(f"👤 {user.full_name}\n📚 Kurslar: {courses}\n🎓 Sertifikatlar: {certs}\n⭐ Ballar: {user.points}\n"
                             f"Kabinet: {settings.public_site_url}/dashboard")


@dp.message(Command("stop"))
async def stop(message: Message):
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.telegram_id == message.chat.id))
        if user:
            user.telegram_id = None
            db.commit()
    await message.answer("Bildirishnomalar o'chirildi.")


async def main() -> None:
    if not settings.telegram_bot_token:
        raise SystemExit("TELEGRAM_BOT_TOKEN sozlanmagan")
    logging.basicConfig(level=logging.INFO)
    bot = Bot(settings.telegram_bot_token)
    await dp.start_polling(bot)


if __name__ == "__main__":
    asyncio.run(main())
