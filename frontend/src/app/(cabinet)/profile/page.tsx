"use client";

import { Send } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, Input, PageTitle, Panel, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { formatDate, REGIONS, ROLE_LABEL } from "@/lib/utils";

interface BadgeOut { code: string; title: string; description: string; awarded_at: string }

export default function ProfilePage() {
  const { user, setUser } = useAuth();
  const { data: badges } = useData<BadgeOut[]>("/me/badges");
  const [f, setF] = useState(() => ({
    full_name: user?.full_name ?? "", phone: user?.phone ?? "", email: user?.email ?? "",
    region: user?.region ?? "", school: user?.school ?? "", subject: user?.subject ?? "", password: "",
  }));
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, string | null> = {};
      for (const [k, v] of Object.entries(f)) if (k !== "password" || v) body[k] = v === "" ? null : v;
      if (!body.full_name) delete body.full_name;
      setUser(await api<User>("/auth/me", { method: "PATCH", body }));
      setF({ ...f, password: "" });
      toast.success("Profil saqlandi");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const linkTelegram = async () => {
    try {
      const r = await api<{ url: string | null; code: string }>("/me/telegram-link", { method: "POST" });
      if (r.url) window.open(r.url, "_blank");
      else toast.info(`Bot sozlanmagan. Kod: ${r.code}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Xatolik");
    }
  };

  const unlinkTelegram = async () => {
    await api("/me/telegram-link", { method: "DELETE" });
    setUser({ ...user, telegram_linked: false });
    toast.success("Telegram uzildi");
  };

  return (
    <>
      <PageTitle title="Profil" sub={`${ROLE_LABEL[user.role]}, ${formatDate(user.created_at)} dan beri`} />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Panel className="p-5 md:p-6">
          <form onSubmit={save} className="space-y-4">
            <Field label="F.I.Sh." hint="Sertifikatda aynan shu ko‘rinishda yoziladi">
              <Input value={f.full_name} onChange={set("full_name")} required minLength={3} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Telefon"><Input value={f.phone} onChange={set("phone")} type="tel" /></Field>
              <Field label="Email"><Input value={f.email} onChange={set("email")} type="email" /></Field>
            </div>
            <Field label="Hudud">
              <Select value={f.region} onChange={set("region")}>
                <option value="">Tanlang</option>
                {REGIONS.map((r) => <option key={r}>{r}</option>)}
              </Select>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Maktab"><Input value={f.school} onChange={set("school")} /></Field>
              <Field label="Fan"><Input value={f.subject} onChange={set("subject")} /></Field>
            </div>
            <Field label="Yangi parol" hint="O‘zgartirmasangiz bo‘sh qoldiring">
              <Input type="password" value={f.password} onChange={set("password")} minLength={6} autoComplete="new-password" />
            </Field>
            <Button type="submit" loading={busy}>Saqlash</Button>
          </form>
        </Panel>

        <div className="space-y-6">
          <Panel className="p-5">
            <p className="font-semibold">Telegram bildirishnomalari</p>
            <p className="mt-1 text-sm text-muted">Yangi darslar, test natijalari va sertifikat haqida xabarni Telegram&apos;da oling.</p>
            {user.telegram_linked ? (
              <div className="mt-4 flex items-center gap-3">
                <Badge tone="board">Ulangan</Badge>
                <Button variant="ghost" size="sm" onClick={unlinkTelegram}>Uzish</Button>
              </div>
            ) : (
              <Button className="mt-4" variant="outline" onClick={linkTelegram}><Send /> Telegram&apos;ni ulash</Button>
            )}
          </Panel>

          <Panel className="p-5">
            <div className="flex items-baseline justify-between">
              <p className="font-semibold">Nishonlar</p>
              <span className="text-sm text-muted">{user.points} ball</span>
            </div>
            {badges?.length ? (
              <ul className="mt-3 space-y-2">
                {badges.map((b) => (
                  <li key={b.code} className="flex items-center gap-3 rounded-lg bg-marker-soft p-2.5">
                    <span className="flex size-9 items-center justify-center rounded-full bg-marker text-sm font-bold">★</span>
                    <span>
                      <span className="block text-sm font-semibold">{b.title}</span>
                      <span className="text-xs text-muted">{b.description}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted">Birinchi darsni yakunlab, birinchi nishoningizni oling.</p>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
