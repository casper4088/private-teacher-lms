"use client";

import { ArrowLeft, ArrowRight, CheckCircle2, Download, FileText, Lock, Video } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { AssignmentBox } from "@/components/AssignmentBox";
import { LessonDiscussion } from "@/components/LessonDiscussion";
import { ProgressBar } from "@/components/ProgressBar";
import { VideoPlayer } from "@/components/VideoPlayer";
import { ErrorNote, LinkButton, PageLoader, Panel } from "@/components/ui";
import type { HeartbeatOut, LessonDetail } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { cn, formatBytes } from "@/lib/utils";

export function LessonView({ id }: { id: number }) {
  const { data: l, error, loading, reload, setData } = useData<LessonDetail>(`/lessons/${id}`);
  const [tab, setTab] = useState<"materials" | "notes" | "qa">("materials");

  const onProgress = useCallback(
    (p: HeartbeatOut) => {
      setData((prev) => (prev ? { ...prev, progress: { ...p }, next_locked: p.is_completed ? false : prev.next_locked } : prev));
    },
    [setData],
  );

  if (loading && !l) return <PageLoader />;
  if (error?.status === 423)
    return (
      <Panel className="mx-auto max-w-lg p-8 text-center">
        <Lock className="mx-auto size-8 text-muted" />
        <p className="mt-3 text-lg font-semibold">Bu dars hali qulflangan</p>
        <p className="mt-1 text-muted">{error.message}</p>
        <LinkButton href="/dashboard" className="mt-5">Kabinetga qaytish</LinkButton>
      </Panel>
    );
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!l) return null;

  const p = l.progress;

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/courses/${l.course_slug}`} className="text-sm text-muted hover:text-board">{l.course_title}</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{l.title}</h1>
        <p className="text-sm text-muted">{l.module_title}</p>
      </div>

      {l.hls_url ? (
        <VideoPlayer
          key={l.id}
          lessonId={l.id}
          src={l.hls_url}
          startAt={p.is_completed ? 0 : p.last_position_sec}
          completed={p.is_completed}
          heartbeatSec={l.heartbeat_interval_sec}
          onProgress={onProgress}
        />
      ) : (
        <div className="flex aspect-video flex-col items-center justify-center gap-2 rounded-xl bg-board-soft text-center text-muted">
          <Video className="size-8" />
          {l.video_status === "processing" ? "Video tayyorlanmoqda, birozdan so‘ng sahifani yangilang." : "Bu darsga hali video yuklanmagan."}
        </div>
      )}

      <Panel className="flex flex-col gap-4 p-4 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium">
              {p.is_completed ? (
                <span className="inline-flex items-center gap-1.5 text-board"><CheckCircle2 className="size-4" /> Dars yakunlangan</span>
              ) : (
                `Ko‘rilgan: ${Math.round(p.watch_percent)}%`
              )}
            </span>
            {!p.is_completed && <span className="text-muted">Yakunlash uchun {l.min_watch_percent}%</span>}
          </div>
          <ProgressBar value={p.watch_percent} threshold={l.min_watch_percent} className="mt-2" label="Videoni ko‘rish darajasi" />
        </div>
        <div className="flex gap-2">
          {l.prev_lesson_id && (
            <LinkButton href={`/lessons/${l.prev_lesson_id}`} variant="outline" aria-label="Oldingi dars"><ArrowLeft /></LinkButton>
          )}
          {l.next_lesson_id ? (
            l.next_locked ? (
              <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-line px-4 text-sm text-muted"><Lock className="size-4" /> Keyingi dars</span>
            ) : (
              <LinkButton href={`/lessons/${l.next_lesson_id}`}>Keyingi dars <ArrowRight /></LinkButton>
            )
          ) : (
            <LinkButton href={`/courses/${l.course_slug}`} variant={p.is_completed ? "default" : "outline"}>Kurs sahifasi</LinkButton>
          )}
        </div>
      </Panel>

      {l.description && <p className="max-w-[70ch] whitespace-pre-line leading-relaxed">{l.description}</p>}

      {l.has_assignment && <AssignmentBox lesson={l} onSubmitted={reload} />}

      <div>
        <div role="tablist" className="flex gap-1 border-b border-line">
          {([["materials", `Materiallar (${l.materials.length})`], ["notes", "Eslatmalarim"], ["qa", "Savol-javob"]] as const).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn("-mb-px border-b-2 px-3 py-2.5 text-sm font-medium", tab === k ? "border-board text-board" : "border-transparent text-muted hover:text-ink")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="pt-4">
          {tab === "materials" &&
            (l.materials.length ? (
              <ul className="grid gap-2 sm:grid-cols-2">
                {l.materials.map((m) => (
                  <li key={m.id}>
                    <a href={m.download_url ?? "#"} target="_blank" rel="noreferrer" className="flex items-center gap-3 rounded-lg border border-line bg-surface p-3 hover:border-board">
                      <FileText className="size-5 text-board" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{m.title}</span>
                        <span className="text-xs uppercase text-muted">{m.file_type} · {formatBytes(m.size_bytes)}</span>
                      </span>
                      <Download className="size-4 text-muted" />
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Bu darsga material biriktirilmagan.</p>
            ))}
          {tab !== "materials" && <LessonDiscussion lessonId={l.id} mode={tab} />}
        </div>
      </div>
    </div>
  );
}
