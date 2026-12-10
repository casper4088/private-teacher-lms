"use client";

import { Award, CheckCircle2, Lock, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { QuizRunner } from "@/components/QuizRunner";
import { Button, ErrorNote, LinkButton, PageLoader, Panel } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { AttemptResult, AttemptStart } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { cn, formatDateTime } from "@/lib/utils";

interface QuizInfo {
  id: number;
  title: string;
  course_slug: string;
  course_title: string;
  is_final: boolean;
  time_limit_min: number | null;
  pass_score: number;
  max_attempts: number | null;
  questions_count: number;
  locked: boolean;
  passed: boolean;
  best_score: number | null;
  attempts: { id: number; score_percent: number | null; passed: boolean; started_at: string; finished_at: string | null }[];
}

export function QuizView({ id }: { id: number }) {
  const { data: info, error, loading, reload } = useData<QuizInfo>(`/quizzes/${id}`);
  const [attempt, setAttempt] = useState<AttemptStart | null>(null);
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !info) return <PageLoader />;
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!info) return null;

  const start = async () => {
    setBusy(true);
    try {
      setResult(null);
      setAttempt(await api<AttemptStart>(`/quizzes/${id}/start`, { method: "POST" }));
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Testni boshlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  if (attempt && !result)
    return (
      <QuizRunner
        attempt={attempt}
        onFinished={(r) => {
          setResult(r);
          setAttempt(null);
          reload();
          window.scrollTo({ top: 0 });
        }}
      />
    );

  const used = info.attempts.length;
  const left = info.max_attempts === null ? null : Math.max(0, info.max_attempts - used);
  const unfinished = info.attempts.some((a) => !a.finished_at);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <Link href={`/courses/${info.course_slug}`} className="text-sm text-muted hover:text-board">{info.course_title}</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{info.title}</h1>
      </div>

      {result && (
        <Panel className={cn("p-6 text-center", result.passed ? "border-board" : "border-brick/40")}>
          {result.passed ? <CheckCircle2 className="mx-auto size-10 text-board" /> : <XCircle className="mx-auto size-10 text-brick" />}
          <p className="mt-3 text-4xl font-semibold tabular-nums">{Math.round(result.score_percent)}%</p>
          <p className="mt-1 text-lg font-semibold">{result.passed ? "Tabriklaymiz, testdan o‘tdingiz!" : "Bu safar o‘tish bali to‘planmadi"}</p>
          <p className="mt-1 text-sm text-muted">
            O‘tish bali {result.pass_score}%.{result.auto_finished && " Vaqt tugagani uchun test avtomatik yakunlandi."}
            {!result.passed && result.attempts_left !== null && ` Qolgan urinishlar: ${result.attempts_left}.`}
          </p>
          {result.details && (
            <div className="mx-auto mt-4 flex max-w-md flex-wrap justify-center gap-1.5">
              {result.details.map((d, i) => (
                <span key={d.question_id} title={d.correct ? "To‘g‘ri" : "Noto‘g‘ri"} className={cn("flex size-8 items-center justify-center rounded-md text-sm font-semibold", d.correct ? "bg-board-soft text-board" : "bg-brick-soft text-brick")}>
                  {i + 1}
                </span>
              ))}
            </div>
          )}
          {result.certificate_id && (
            <LinkButton href="/certificates" variant="marker" size="lg" className="mt-5"><Award /> Sertifikatingiz tayyor</LinkButton>
          )}
        </Panel>
      )}

      {info.locked ? (
        <Panel className="p-6 text-center">
          <Lock className="mx-auto size-8 text-muted" />
          <p className="mt-3 font-semibold">Test hali ochilmagan</p>
          <p className="mt-1 text-sm text-muted">Avval oldingi darslarni yakunlang.</p>
        </Panel>
      ) : (
        <Panel className="p-6">
          <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
            <Item label="Savollar" value={String(info.questions_count)} />
            <Item label="Vaqt" value={info.time_limit_min ? `${info.time_limit_min} daqiqa` : "Cheklanmagan"} />
            <Item label="O‘tish bali" value={`${info.pass_score}%`} />
            <Item label="Urinishlar" value={info.max_attempts ? `${used} / ${info.max_attempts}` : String(used)} />
          </dl>
          <p className="mt-4 text-sm text-muted">
            Savollar va javob variantlari har urinishda aralashtiriladi. Javoblaringiz avtomatik saqlanadi;
            {info.time_limit_min ? " vaqt tugaganda test o‘zi yakunlanadi." : " istalgan vaqtda yakunlashingiz mumkin."}
          </p>
          <div className="mt-5">
            {info.passed && info.is_final ? (
              <p className="font-medium text-board">Siz bu imtihondan o‘tgansiz. Eng yaxshi natija: {Math.round(info.best_score ?? 0)}%.</p>
            ) : left === 0 && !unfinished ? (
              <p className="font-medium text-brick">Urinishlar soni tugadi. Qo‘shimcha urinish uchun trener yoki administratorga murojaat qiling.</p>
            ) : (
              <Button size="lg" onClick={start} loading={busy}>
                {unfinished ? "Testni davom ettirish" : used ? "Qayta topshirish" : "Testni boshlash"}
              </Button>
            )}
          </div>
        </Panel>
      )}

      {info.attempts.some((a) => a.finished_at) && (
        <section>
          <h2 className="mb-2 font-semibold">Urinishlar tarixi</h2>
          <Panel className="divide-y divide-line">
            {info.attempts.filter((a) => a.finished_at).map((a, i) => (
              <div key={a.id} className="flex items-center justify-between px-4 py-3 text-sm">
                <span>{i + 1}-urinish <span className="text-muted">({formatDateTime(a.finished_at)})</span></span>
                <span className={cn("font-semibold tabular-nums", a.passed ? "text-board" : "text-brick")}>{Math.round(a.score_percent ?? 0)}%</span>
              </div>
            ))}
          </Panel>
        </section>
      )}
    </div>
  );
}

function Item({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="mt-0.5 font-semibold">{value}</dd>
    </div>
  );
}
