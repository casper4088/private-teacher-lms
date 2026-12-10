"use client";

import { Award, Clock, PlayCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { LessonTrack } from "@/components/LessonTrack";
import { ProgressBar } from "@/components/ProgressBar";
import { Badge, Button, ErrorNote, LinkButton, PageLoader, Panel } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { CourseDetail } from "@/lib/types";
import { useData } from "@/lib/use-data";

export function CourseView({ slug }: { slug: string }) {
  const { user } = useAuth();
  const router = useRouter();
  const { data: c, error, loading, reload } = useData<CourseDetail>(`/courses/${slug}`);
  const [busy, setBusy] = useState(false);

  if (loading && !c) return <PageLoader />;
  if (error) return <ErrorNote message={error.status === 404 ? "Kurs topilmadi" : error.message} onRetry={reload} />;
  if (!c) return null;

  const enroll = async () => {
    if (!user) return router.push(`/login?next=/courses/${slug}`);
    setBusy(true);
    try {
      await api(`/courses/${c.id}/enroll`, { method: "POST" });
      toast.success("Kursga yozildingiz");
      await reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Yozilib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const total = c.modules.reduce((n, m) => n + m.lessons.length, 0);
  const minutes = Math.round(c.modules.reduce((n, m) => n + m.lessons.reduce((k, l) => k + l.duration_sec, 0), 0) / 60);

  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div className="min-w-0">
        <Link href="/courses" className="text-sm text-muted hover:text-board">Kurslar katalogi</Link>
        <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-tight md:text-[34px]">{c.title}</h1>
        {c.author_name && <p className="mt-2 text-muted">Muallif: {c.author_name}</p>}
        {c.description && <p className="mt-4 max-w-[68ch] whitespace-pre-line leading-relaxed">{c.description}</p>}

        <div className="mt-8">
          <h2 className="mb-4 text-lg font-semibold">Kurs tarkibi</h2>
          {c.sequential && c.enrolled && (
            <p className="mb-4 text-sm text-muted">Darslar ketma-ket ochiladi: keyingi dars oldingisi yakunlangandan keyin ochiladi.</p>
          )}
          <LessonTrack modules={c.modules} finals={c.final_quizzes} currentLessonId={c.next_lesson_id} enrolled={c.enrolled} />
        </div>
      </div>

      <aside className="lg:sticky lg:top-8 lg:self-start">
        <Panel className="p-5">
          {c.enrolled ? (
            <>
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-muted">O‘zlashtirish</span>
                <span className="text-2xl font-semibold tabular-nums">{Math.round(c.progress_percent ?? 0)}%</span>
              </div>
              <ProgressBar value={c.progress_percent ?? 0} className="mt-2" />
              <p className="mt-2 text-sm text-muted">{c.lessons_completed} / {total} dars yakunlangan</p>
              {c.certificate_id ? (
                <LinkButton href="/certificates" variant="marker" className="mt-5 w-full" size="lg"><Award /> Sertifikatni ko‘rish</LinkButton>
              ) : c.next_lesson_id ? (
                <LinkButton href={`/lessons/${c.next_lesson_id}`} className="mt-5 w-full" size="lg">
                  <PlayCircle /> {c.lessons_completed ? "Davom ettirish" : "Boshlash"}
                </LinkButton>
              ) : (
                c.final_quizzes[0] && !c.final_quizzes[0].locked && (
                  <LinkButton href={`/quizzes/${c.final_quizzes[0].id}`} className="mt-5 w-full" size="lg">Yakuniy imtihonga o‘tish</LinkButton>
                )
              )}
            </>
          ) : (
            <>
              <p className="text-lg font-semibold">Kursga yozilish bepul</p>
              <p className="mt-1 text-sm text-muted">
                Barcha darslarni ko‘rib, yakuniy imtihondan o‘tsangiz sertifikat avtomatik beriladi.
              </p>
              <Button onClick={enroll} loading={busy} className="mt-5 w-full" size="lg">Kursga yozilish</Button>
            </>
          )}
          <dl className="mt-6 space-y-2 border-t border-line pt-4 text-sm">
            <Row label="Darslar" value={`${total} ta`} />
            {minutes > 0 && <Row label="Video davomiyligi" value={`${minutes} daqiqa`} />}
            {c.hours_count > 0 && <Row label="Akademik soat" value={String(c.hours_count)} />}
            <Row label="Sertifikat" value="PDF + QR kod" />
          </dl>
          {!c.is_published && <Badge tone="marker" className="mt-4"><Clock className="size-3" /> Nashr etilmagan</Badge>}
        </Panel>
      </aside>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
