"use client";

import { ChevronLeft, ChevronRight, Timer } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { Answer, AttemptResult, AttemptStart, ServedQuestion } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button, Dialog, ErrorNote, Panel, Select } from "./ui";

const TYPE_HINT = {
  single: "Bitta to‘g‘ri javobni tanlang",
  multiple: "Barcha to‘g‘ri javoblarni belgilang",
  matching: "Har bir chap bandga mos javobni tanlang",
};

export function QuizRunner({ attempt, onFinished }: { attempt: AttemptStart; onFinished: (r: AttemptResult) => void }) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [index, setIndex] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);

  // timer: trust the server's clock, not the device's
  const deadline = attempt.deadline_at ? new Date(attempt.deadline_at).getTime() : null;
  const [left, setLeft] = useState<number | null>(null);

  // restore autosaved answers (attempt resumed after reload)
  useEffect(() => {
    api<{ answers: Record<string, Answer> }>(`/quizzes/attempts/${attempt.attempt_id}/answers`)
      .then((r) => setAnswers(r.answers ?? {}))
      .catch(() => {});
  }, [attempt.attempt_id]);

  const submit = useCallback(
    async (final: Record<string, Answer>) => {
      if (submitted.current) return;
      submitted.current = true;
      setBusy(true);
      try {
        onFinished(await api<AttemptResult>(`/quizzes/attempts/${attempt.attempt_id}/submit`, { method: "POST", body: { answers: final } }));
      } catch (e) {
        submitted.current = false;
        setError(e instanceof ApiError ? e.message : "Javoblarni yuborib bo‘lmadi. Internetni tekshirib qayta urinib ko‘ring.");
      } finally {
        setBusy(false);
        setConfirm(false);
      }
    },
    [attempt.attempt_id, onFinished],
  );

  const answersRef = useRef(answers);
  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    if (!deadline) return;
    const skew = new Date(attempt.server_time).getTime() - Date.now();
    const id = setInterval(() => {
      const ms = Math.max(0, deadline - (Date.now() + skew));
      setLeft(ms);
      if (ms === 0) {
        clearInterval(id);
        submit(answersRef.current); // time is up: finish automatically
      }
    }, 500);
    return () => clearInterval(id);
  }, [deadline, attempt.server_time, submit]);

  // autosave (debounced) so answers survive a reload or an expired timer
  useEffect(() => {
    if (!Object.keys(answers).length) return;
    const t = setTimeout(() => {
      if (submitted.current) return;
      api(`/quizzes/attempts/${attempt.attempt_id}/answers`, { method: "PUT", body: { answers } }).catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [answers, attempt.attempt_id]);

  const qs = attempt.questions;
  const q = qs[index];
  const set = (qid: number, a: Answer) => setAnswers((prev) => ({ ...prev, [String(qid)]: a }));
  const isAnswered = (x: ServedQuestion) => {
    const a = answers[String(x.id)];
    if (a === undefined) return false;
    if (Array.isArray(a)) return a.length > 0;
    if (typeof a === "object") return Object.keys(a).length === (x.left?.length ?? 0);
    return true;
  };
  const unanswered = qs.filter((x) => !isAnswered(x)).length;

  const mm = left !== null ? Math.floor(left / 60000) : 0;
  const ss = left !== null ? Math.floor((left % 60000) / 1000) : 0;

  return (
    <div className="space-y-5">
      <div className="sticky top-14 z-20 -mx-4 flex items-center gap-3 border-b border-line bg-paper/95 px-4 py-3 backdrop-blur md:top-0">
        <p className="font-semibold">{attempt.quiz_title}</p>
        <span className="text-sm text-muted">{index + 1} / {qs.length}</span>
        {deadline !== null && (
          <span
            role="timer"
            aria-live="off"
            className={cn("ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-semibold tabular-nums", left !== null && left < 60000 ? "bg-brick text-white" : "bg-board-soft text-board")}
          >
            <Timer className="size-4" /> {left === null ? "--:--" : `${String(mm).padStart(2, "0")}:${String(ss).padStart(2, "0")}`}
          </span>
        )}
      </div>

      {error && <ErrorNote message={error} />}

      <Panel className="p-5 md:p-7">
        <p className="text-sm text-muted">{TYPE_HINT[q.question_type]}{q.points > 1 && `, ${q.points} ball`}</p>
        <h2 className="mt-2 text-lg font-semibold leading-snug md:text-xl">{q.text}</h2>
        <div className="mt-5">
          {q.question_type === "single" && (
            <div className="space-y-2" role="radiogroup">
              {q.options.map((o) => {
                const on = answers[String(q.id)] === o.id;
                return (
                  <button
                    key={o.id}
                    role="radio"
                    aria-checked={on}
                    onClick={() => set(q.id, o.id)}
                    className={cn("flex w-full items-center gap-3 rounded-lg border p-3.5 text-left", on ? "border-board bg-board-soft" : "border-line hover:border-board/50")}
                  >
                    <span className={cn("size-5 shrink-0 rounded-full border-2", on ? "border-[6px] border-board" : "border-line")} />
                    {o.text}
                  </button>
                );
              })}
            </div>
          )}
          {q.question_type === "multiple" && (
            <div className="space-y-2">
              {q.options.map((o) => {
                const cur = (answers[String(q.id)] as string[] | undefined) ?? [];
                const on = cur.includes(o.id);
                return (
                  <button
                    key={o.id}
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => set(q.id, on ? cur.filter((x) => x !== o.id) : [...cur, o.id])}
                    className={cn("flex w-full items-center gap-3 rounded-lg border p-3.5 text-left", on ? "border-board bg-board-soft" : "border-line hover:border-board/50")}
                  >
                    <span className={cn("flex size-5 shrink-0 items-center justify-center rounded border-2 text-xs text-white", on ? "border-board bg-board" : "border-line")}>
                      {on && "✓"}
                    </span>
                    {o.text}
                  </button>
                );
              })}
            </div>
          )}
          {q.question_type === "matching" && (
            <div className="space-y-3">
              {q.left?.map((l) => {
                const cur = (answers[String(q.id)] as Record<string, string> | undefined) ?? {};
                return (
                  <div key={l.id} className="grid items-center gap-2 sm:grid-cols-2">
                    <span className="rounded-lg bg-paper p-3 font-medium">{l.text}</span>
                    <Select
                      aria-label={`${l.text} uchun javob`}
                      value={cur[l.id] ?? ""}
                      onChange={(e) => {
                        const next = { ...cur };
                        if (e.target.value) next[l.id] = e.target.value;
                        else delete next[l.id];
                        set(q.id, next);
                      }}
                    >
                      <option value="">Tanlang</option>
                      {q.right?.map((r) => <option key={r.id} value={r.id}>{r.text}</option>)}
                    </Select>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Panel>

      <div className="flex items-center gap-2">
        <Button variant="outline" onClick={() => setIndex(index - 1)} disabled={index === 0}><ChevronLeft /> Oldingi</Button>
        {index < qs.length - 1 ? (
          <Button onClick={() => setIndex(index + 1)} className="ml-auto">Keyingi <ChevronRight /></Button>
        ) : (
          <Button variant="marker" onClick={() => setConfirm(true)} className="ml-auto">Testni yakunlash</Button>
        )}
      </div>

      <nav aria-label="Savollar" className="flex flex-wrap gap-1.5">
        {qs.map((x, i) => (
          <button
            key={x.id}
            onClick={() => setIndex(i)}
            aria-label={`${i + 1}-savol${isAnswered(x) ? ", javob berilgan" : ""}`}
            className={cn(
              "size-9 rounded-md border text-sm font-medium tabular-nums",
              i === index ? "border-board bg-board text-white" : isAnswered(x) ? "border-board/40 bg-board-soft text-board" : "border-line bg-surface",
            )}
          >
            {i + 1}
          </button>
        ))}
      </nav>

      <Dialog open={confirm} onClose={() => setConfirm(false)} title="Testni yakunlaysizmi?">
        <p className="text-[15px] text-muted">
          {unanswered ? `${unanswered} ta savolga javob berilmagan. ` : "Barcha savollarga javob berildi. "}
          Yakunlangandan keyin javoblarni o‘zgartirib bo‘lmaydi.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setConfirm(false)}>Davom etish</Button>
          <Button variant="marker" loading={busy} onClick={() => submit(answers)}>Yakunlash</Button>
        </div>
      </Dialog>
    </div>
  );
}
