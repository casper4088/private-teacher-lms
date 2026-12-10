"""Telegram integration via aiogram: outgoing notifications, account linking, Login Widget check."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import logging
import time

from app.core.config import settings

log = logging.getLogger(__name__)


async def _send(chat_id: int, text: str) -> None:
    from aiogram import Bot
    from aiogram.client.default import DefaultBotProperties
    from aiogram.enums import ParseMode

    bot = Bot(settings.telegram_bot_token, default=DefaultBotProperties(parse_mode=ParseMode.HTML))
    try:
        await bot.send_message(chat_id, text, disable_web_page_preview=True)
    finally:
        await bot.session.close()


def send_message(chat_id: int, text: str) -> bool:
    if not settings.telegram_bot_token:
        log.info("Telegram token not configured; skipping message to %s", chat_id)
        return False
    try:
        asyncio.run(_send(chat_id, text))
        return True
    except Exception:  # never break the business flow because of Telegram
        log.exception("Telegram send failed")
        return False


def bot_link(code: str) -> str | None:
    if not settings.telegram_bot_username:
        return None
    return f"https://t.me/{settings.telegram_bot_username}?start={code}"


def verify_login_widget(data: dict) -> bool:
    """Validate data from the Telegram Login Widget (https://core.telegram.org/widgets/login#checking-authorization)."""
    if not settings.telegram_bot_token:
        return False
    received = data.get("hash")
    if not received:
        return False
    check = "\n".join(f"{k}={data[k]}" for k in sorted(data) if k != "hash" and data[k] is not None)
    secret = hashlib.sha256(settings.telegram_bot_token.encode()).digest()
    expected = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, received):
        return False
    return time.time() - int(data.get("auth_date", 0)) < 86400
