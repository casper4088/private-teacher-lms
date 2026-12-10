"use client";

import { useEffect, useRef } from "react";

const BOT = process.env.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME;

/** Official Telegram Login Widget. Rendered only when a bot username is configured. */
export function TelegramLogin({ onAuth }: { onAuth: (data: Record<string, unknown>) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!BOT || !ref.current) return;
    (window as unknown as Record<string, unknown>).onTelegramAuth = onAuth;
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-widget.js?22";
    s.async = true;
    s.setAttribute("data-telegram-login", BOT);
    s.setAttribute("data-size", "large");
    s.setAttribute("data-radius", "8");
    s.setAttribute("data-onauth", "onTelegramAuth(user)");
    s.setAttribute("data-request-access", "write");
    ref.current.replaceChildren(s);
  }, [onAuth]);
  if (!BOT) return null;
  return (
    <div className="mt-6 border-t border-line pt-6 text-center">
      <p className="mb-3 text-sm text-muted">yoki Telegram orqali kiring</p>
      <div ref={ref} className="flex justify-center" />
    </div>
  );
}
