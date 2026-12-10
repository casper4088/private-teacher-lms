"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { TelegramLogin } from "@/components/TelegramLogin";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export function LoginForm() {
  const { login, telegramLogin } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/dashboard";
  const [form, setForm] = useState({ login: "", password: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const done = useCallback(
    (role: string) => router.replace(next === "/dashboard" && role !== "learner" ? "/admin" : next),
    [router, next],
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const u = await login(form.login, form.password);
      done(u.role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Kirib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const onTelegram = useCallback(
    async (data: Record<string, unknown>) => {
      try {
        const u = await telegramLogin(data);
        done(u.role);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : "Telegram orqali kirib bo‘lmadi");
      }
    },
    [telegramLogin, done],
  );

  return (
    <>
      <h1 className="text-xl font-semibold">Shaxsiy kabinetga kirish</h1>
      <p className="mt-1 text-sm text-muted">Telefon raqam yoki email va parolingizni kiriting.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {error && <ErrorNote message={error} />}
        <Field label="Telefon yoki email">
          <Input
            autoComplete="username"
            inputMode="email"
            required
            value={form.login}
            onChange={(e) => setForm({ ...form, login: e.target.value })}
            placeholder="90 123 45 67 yoki ism@mail.uz"
          />
        </Field>
        <Field label="Parol">
          <Input
            type="password"
            autoComplete="current-password"
            required
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Kirish</Button>
      </form>
      <TelegramLogin onAuth={onTelegram} />
      <p className="mt-6 text-center text-sm text-muted">
        Akkauntingiz yo‘qmi?{" "}
        <Link href="/register" className="font-semibold text-board hover:underline">Ro‘yxatdan o‘ting</Link>
      </p>
    </>
  );
}
