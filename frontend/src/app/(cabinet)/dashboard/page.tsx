"use client";

import { CalendarClock, PlayCircle } from "lucide-react";
import Link from "next/link";
import { CourseCardView } from "@/components/CourseCardView";
import { ProgressBar } from "@/components/ProgressBar";
import { Empty, ErrorNote, LinkButton, PageLoader, Panel } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import type { CourseCard } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { formatDate, formatDuration } from "@/lib/utils";

interface Dashboard {
  user: { full_name: string; points: number };
  overall_percent: number;
  in_progress: CourseCard[];
  completed: CourseCard[];
  continue: { course_slug: string; course_title: string; lesson_id: number; lesson_title: string; position_sec: number; watch_percent: number } | null;
  deadlines: { lesson_id: number; lesson_title: string; course_title: string; due_at: string }[];
  certificates_count: number;
}

function greeting() {
  const h = new Date().getHours();
  if (h < 11) return "Xayrli tong";
  if (h < 18) return "Xayrli kun";
  return "Xayrli kech";
}

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useData<Dashboard>("/me/dashboard");
  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!data) return null;
  // Names are written "Familiya Ism Otasining ismi": greet by the given name.
  const parts = (user?.full_name ?? "").trim().split(/\s+/);
  const firstName = parts[1] ?? parts[0];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight md:text-[28px]">{greeting()}, {firstName}!</h1>
        <p className="mt-1 text-muted">
          {data.in_progress.length
            ? `${data.in_progress.length} ta kurs davom etmoqda. Umumiy o‘zlashtirish: ${Math.round(data.overall_percent)}%.`
            : "Boshlash uchun katalogdan kurs tanlang."}
        </p>
      </div>

      {data.continue && (
        <Panel className="overflow-hidden border-board">
          <div className="flex flex-col gap-4 bg-board p-5 text-white md:flex-row md:items-center md:p-6">
            <div className="min-w-0 flex-1">
              <p className="text-sm text-white/70">{data.continue.course_title}</p>
              <p className="mt-1 text-lg font-semibold">{data.continue.lesson_title}</p>
              <div className="mt-3 flex items-center gap-3">
                <ProgressBar value={data.continue.watch_percent} threshold={85} size="sm" className="max-w-xs [&>div]:bg-white/15" />
                <span className="text-sm tabular-nums text-white/80">
                  {data.continue.position_sec > 0 ? `${formatDuration(data.continue.position_sec)} dan` : "Boshidan"}
                </span>
              </div>
            </div>
            <LinkButton href={`/lessons/${data.continue.lesson_id}`} variant="marker" size="lg">
              <PlayCircle /> Davom ettirish
            </LinkButton>
          </div>
        </Panel>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Umumiy o‘zlashtirish" value={`${Math.round(data.overall_percent)}%`} />
        <Stat label="Sertifikatlar" value={String(data.certificates_count)} href="/certificates" />
        <Stat label="To‘plangan ballar" value={String(data.user.points)} href="/profile" />
      </div>

      {data.deadlines.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Yaqin muddatli topshiriqlar</h2>
          <Panel className="divide-y divide-line">
            {data.deadlines.map((d) => (
              <Link key={d.lesson_id} href={`/lessons/${d.lesson_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-paper">
                <CalendarClock className="size-5 text-brick" />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{d.lesson_title}</p>
                  <p className="truncate text-sm text-muted">{d.course_title}</p>
                </div>
                <span className="text-sm font-medium text-brick">{formatDate(d.due_at)}</span>
              </Link>
            ))}
          </Panel>
        </section>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">Davom etayotgan kurslar</h2>
        {data.in_progress.length ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.in_progress.map((c) => <CourseCardView key={c.id} c={c} />)}
          </div>
        ) : (
          <Empty title="Hozircha faol kurs yo‘q" action={<LinkButton href="/courses">Kurslar katalogi</LinkButton>}>
            Katalogdan o‘zingizga kerakli kursni tanlang va yoziling.
          </Empty>
        )}
      </section>

      {data.completed.length > 0 && (
        <section>
          <h2 className="mb-3 text-lg font-semibold">Tugatilgan kurslar</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.completed.map((c) => <CourseCardView key={c.id} c={c} />)}
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value, href }: { label: string; value: string; href?: string }) {
  const inner = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
    </>
  );
  return href ? (
    <Link href={href} className="rounded-xl border border-line bg-surface p-4 hover:border-board">{inner}</Link>
  ) : (
    <div className="rounded-xl border border-line bg-surface p-4">{inner}</div>
  );
}
