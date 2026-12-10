"use client";

import { QrCode, ShieldCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/AppShell";
import { Button, Input, LinkButton } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useData } from "@/lib/use-data";
import type { CourseCard } from "@/lib/types";

const STEPS = [
  { title: "Videodarsni ko‘ring", text: "Sekin internetda ham 360p dan 1080p gacha avtomatik moslashadi. Dars videoning 85 foizi ko‘rilganda yakunlanadi." },
  { title: "Testni topshiring", text: "Modul testlari va yakuniy imtihon. Natija darhol ko‘rinadi." },
  { title: "Sertifikat oling", text: "Seriya raqamli PDF sertifikat avtomatik beriladi. QR kod orqali istalgan kishi uni tekshira oladi." },
];

export default function Landing() {
  const { user } = useAuth();
  const router = useRouter();
  const [code, setCode] = useState("");
  const { data: courses } = useData<CourseCard[]>("/courses?limit=6");

  const verify = (e: React.FormEvent) => {
    e.preventDefault();
    const m = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.exec(code);
    if (m) router.push(`/verify/${m[0].toLowerCase()}`);
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
        <Logo />
        {user ? (
          <LinkButton href="/dashboard">Kabinetga o‘tish</LinkButton>
        ) : (
          <div className="flex gap-2">
            <LinkButton href="/login" variant="ghost">Kirish</LinkButton>
            <LinkButton href="/register">Ro‘yxatdan o‘tish</LinkButton>
          </div>
        )}
      </header>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 md:grid-cols-[1.1fr_1fr] md:pt-16">
        <div>
          <h1 className="text-[34px] font-semibold leading-[1.1] tracking-tight md:text-[52px]">
            Malaka oshirish kursini telefoningizdan o‘ting va sertifikatni shu yerda oling.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
            O‘qituvchilar uchun videodarslar, dars materiallari, testlar va amaliy topshiriqlar bir joyda.
            Kursni tugatganingizda tartib raqamli elektron sertifikat avtomatik beriladi.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <LinkButton href={user ? "/courses" : "/register"} size="lg">
              {user ? "Kurslarni ko‘rish" : "Bepul ro‘yxatdan o‘tish"}
            </LinkButton>
            <LinkButton href="/courses" size="lg" variant="outline">Kurslar katalogi</LinkButton>
          </div>
        </div>

        {/* The certificate is the product's end goal, so the hero shows one, with a real verification box. */}
        <div className="relative">
          <div className="rotate-[-1.5deg] rounded-xl border-[6px] border-board bg-surface p-6 shadow-[0_30px_60px_-30px_rgba(20,35,33,.45)] md:p-8">
            <div className="rounded-md border border-marker p-5 md:p-6">
              <p className="text-center text-xs text-muted">Pedagogik kadrlar malakasini oshirish markazi</p>
              <p className="mt-3 text-center text-3xl font-semibold tracking-[0.18em] text-board md:text-4xl">SERTIFIKAT</p>
              <p className="mt-4 text-center text-xl font-semibold">Karimova Aziza</p>
              <p className="mx-auto mt-2 max-w-xs text-center text-sm text-muted">
                «Raqamli pedagogika asoslari» kursini 36 akademik soat hajmida tamomladi
              </p>
              <div className="mt-6 flex items-end justify-between">
                <div>
                  <p className="text-[11px] text-muted">Seriya raqami</p>
                  <p className="font-semibold tabular-nums text-brick">PKM-2026-00001</p>
                </div>
                <QrCode className="size-14 text-ink" strokeWidth={1.4} aria-hidden />
              </div>
            </div>
          </div>
          <form onSubmit={verify} className="relative z-10 mx-auto -mt-5 flex max-w-md gap-2 rounded-xl border border-line bg-surface p-2 shadow-sm">
            <label htmlFor="verify" className="sr-only">Sertifikat tekshiruv kodi</label>
            <Input id="verify" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Tekshiruv havolasi yoki kodi" className="border-0 focus:ring-0" />
            <Button type="submit" variant="marker"><ShieldCheck /> Tekshirish</Button>
          </form>
        </div>
      </section>

      <section className="border-y border-line bg-surface">
        <ol className="mx-auto grid max-w-6xl gap-8 px-4 py-12 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="flex gap-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-board text-sm font-semibold text-white">{i + 1}</span>
              <div>
                <h2 className="font-semibold">{s.title}</h2>
                <p className="mt-1 text-[15px] leading-relaxed text-muted">{s.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {courses && courses.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-14">
          <h2 className="text-2xl font-semibold tracking-tight">Ochiq kurslar</h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => (
              <a key={c.id} href={`/courses/${c.slug}`} className="group rounded-xl border border-line bg-surface p-5 hover:border-board">
                <p className="font-semibold group-hover:text-board">{c.title}</p>
                <p className="mt-2 line-clamp-2 text-sm text-muted">{c.description}</p>
                <p className="mt-4 text-sm text-muted">{c.lessons_count} ta dars, {c.hours_count} soat</p>
              </a>
            ))}
          </div>
        </section>
      )}

      <footer className="border-t border-line py-8 text-center text-sm text-muted">
        © {new Date().getFullYear()} Malaka LMS
      </footer>
    </div>
  );
}
