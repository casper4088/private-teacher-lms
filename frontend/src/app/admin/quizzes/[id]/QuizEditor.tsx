"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, ErrorNote, Field, Input, PageLoader, Panel, Select, Switch, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { Option } from "@/lib/types";
import { useData } from "@/lib/use-data";

type QType = "single" | "multiple" | "matching";
interface QuestionAdmin { id: number; text: string; question_type: QType; options_json: Option[] | { left: Option[]; right: Option[] }; correct_answer_json: string | string[] | Record<string, string>; points: number }
interface QuizAdmin { id: number; course_id: number; module_id: number | null; title: string; is_final: boolean; time_limit_min: number | null; pass_score: number; max_attempts: number | null; questions_per_attempt: number | null; show_answers: boolean; questions: QuestionAdmin[] }

const TYPE_LABEL: Record<QType, string> = { single: "Bir tanlovli", multiple: "Ko‘p tanlovli", matching: "Moslashtirish" };

export function QuizEditor({ id }: { id: number }) {
  const { data: q, error, loading, reload } = useData<QuizAdmin>(`/admin/quizzes/${id}`);
  const [s, setS] = useState<Partial<QuizAdmin>>({});
  const [editing, setEditing] = useState<QuestionAdmin | "new" | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed settings form
    if (q) setS(q);
  }, [q]);

  if (loading && !q) return <PageLoader />;
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!q) return null;

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api(`/admin/quizzes/${id}`, {
        method: "PATCH",
        body: {
          title: s.title, time_limit_min: s.time_limit_min || null, pass_score: s.pass_score, max_attempts: s.max_attempts || null,
          questions_per_attempt: s.questions_per_attempt || null, show_answers: s.show_answers,
        },
      });
      toast.success("Sozlamalar saqlandi");
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <Link href={`/admin/courses/${q.course_id}`} className="text-sm text-muted hover:text-board">Kursga qaytish</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{q.title}</h1>
        <div className="mt-2">{q.is_final ? <Badge tone="marker">Yakuniy imtihon</Badge> : <Badge>Modul testi</Badge>}</div>
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <Panel className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">Savollar banki ({q.questions.length})</h2>
            <Button size="sm" onClick={() => setEditing("new")}><Plus /> Savol</Button>
          </div>
          <ol className="space-y-2">
            {q.questions.map((x, i) => (
              <li key={x.id} className="flex items-start gap-3 rounded-lg border border-line p-3">
                <span className="mt-0.5 text-sm tabular-nums text-muted">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{x.text}</p>
                  <p className="text-xs text-muted">{TYPE_LABEL[x.question_type]}, {x.points} ball</p>
                </div>
                <button aria-label="Tahrirlash" onClick={() => setEditing(x)} className="text-muted hover:text-board"><Pencil className="size-4" /></button>
                <button aria-label="O‘chirish" className="text-muted hover:text-brick" onClick={async () => {
                  if (!confirm("Savol o‘chirilsinmi?")) return;
                  await api(`/admin/questions/${x.id}`, { method: "DELETE" });
                  reload();
                }}><Trash2 className="size-4" /></button>
              </li>
            ))}
            {q.questions.length === 0 && <p className="text-sm text-muted">Savol qo‘shing. Tinglovchiga savollar va variantlar aralashtirilgan holda beriladi.</p>}
          </ol>
        </Panel>

        <Panel className="h-fit p-5">
          <h2 className="mb-4 font-semibold">Sozlamalar</h2>
          <form onSubmit={saveSettings} className="space-y-4">
            <Field label="Nomi"><Input value={s.title ?? ""} onChange={(e) => setS({ ...s, title: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Vaqt, daqiqa"><Input type="number" min={0} value={s.time_limit_min ?? 0} onChange={(e) => setS({ ...s, time_limit_min: Number(e.target.value) })} /></Field>
              <Field label="O‘tish bali, %"><Input type="number" min={0} max={100} value={s.pass_score ?? 70} onChange={(e) => setS({ ...s, pass_score: Number(e.target.value) })} /></Field>
              <Field label="Urinishlar"><Input type="number" min={0} value={s.max_attempts ?? 0} onChange={(e) => setS({ ...s, max_attempts: Number(e.target.value) })} /></Field>
              <Field label="Har urinishda savol"><Input type="number" min={0} value={s.questions_per_attempt ?? 0} onChange={(e) => setS({ ...s, questions_per_attempt: Number(e.target.value) })} /></Field>
            </div>
            <p className="text-xs text-muted">0: cheklanmagan / bankdagi barcha savollar.</p>
            <Switch checked={!!s.show_answers} onChange={(v) => setS({ ...s, show_answers: v })} label="Natijada to‘g‘ri javoblarni ko‘rsatish" />
            <Button type="submit">Saqlash</Button>
          </form>
        </Panel>
      </div>
      {editing && <QuestionForm quizId={id} q={editing === "new" ? null : editing} onClose={() => { setEditing(null); reload(); }} />}
    </div>
  );
}

const letters = "abcdefghij";

function QuestionForm({ quizId, q, onClose }: { quizId: number; q: QuestionAdmin | null; onClose: () => void }) {
  const [type, setType] = useState<QType>(q?.question_type ?? "single");
  const [text, setText] = useState(q?.text ?? "");
  const [points, setPoints] = useState(q?.points ?? 1);
  const [options, setOptions] = useState<Option[]>(
    q && Array.isArray(q.options_json) ? q.options_json : [{ id: "a", text: "" }, { id: "b", text: "" }, { id: "c", text: "" }],
  );
  const [correct, setCorrect] = useState<string[]>(
    q && type !== "matching" ? (Array.isArray(q.correct_answer_json) ? q.correct_answer_json : [String(q.correct_answer_json)]) : [],
  );
  const [pairs, setPairs] = useState<{ left: string; right: string }[]>(() => {
    if (q && q.question_type === "matching" && !Array.isArray(q.options_json)) {
      const o = q.options_json;
      const c = q.correct_answer_json as Record<string, string>;
      return o.left.map((l) => ({ left: l.text, right: o.right.find((r) => r.id === c[l.id])?.text ?? "" }));
    }
    return [{ left: "", right: "" }, { left: "", right: "" }];
  });
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    let body;
    if (type === "matching") {
      const ps = pairs.filter((p) => p.left && p.right);
      body = {
        text, question_type: type, points,
        options: { left: ps.map((p, i) => ({ id: `l${i + 1}`, text: p.left })), right: ps.map((p, i) => ({ id: `r${i + 1}`, text: p.right })) },
        correct_answer: Object.fromEntries(ps.map((_, i) => [`l${i + 1}`, `r${i + 1}`])),
      };
    } else {
      const opts = options.filter((o) => o.text.trim());
      body = { text, question_type: type, points, options: opts, correct_answer: type === "single" ? correct[0] : correct };
    }
    setBusy(true);
    try {
      await api(q ? `/admin/questions/${q.id}` : `/admin/quizzes/${quizId}/questions`, { method: q ? "PUT" : "POST", body });
      toast.success("Savol saqlandi");
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={q ? "Savolni tahrirlash" : "Yangi savol"} wide>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_120px]">
          <Field label="Turi">
            <Select value={type} onChange={(e) => { setType(e.target.value as QType); setCorrect([]); }}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Ball"><Input type="number" min={1} max={100} value={points} onChange={(e) => setPoints(Number(e.target.value))} /></Field>
        </div>
        <Field label="Savol matni"><Textarea required value={text} onChange={(e) => setText(e.target.value)} /></Field>

        {type !== "matching" ? (
          <div>
            <p className="mb-2 text-sm font-medium">Variantlar <span className="font-normal text-muted">(to‘g‘ri javobni belgilang)</span></p>
            <div className="space-y-2">
              {options.map((o, i) => (
                <div key={o.id} className="flex items-center gap-2">
                  <input
                    type={type === "single" ? "radio" : "checkbox"}
                    name="correct"
                    aria-label={`${i + 1}-variant to‘g‘ri`}
                    checked={correct.includes(o.id)}
                    onChange={(e) => setCorrect(type === "single" ? [o.id] : e.target.checked ? [...correct, o.id] : correct.filter((c) => c !== o.id))}
                    className="size-4 accent-[#1f4e4a]"
                  />
                  <Input value={o.text} onChange={(e) => setOptions(options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)))} placeholder={`${i + 1}-variant`} />
                  {options.length > 2 && (
                    <button type="button" aria-label="Variantni o‘chirish" className="text-muted hover:text-brick" onClick={() => { setOptions(options.filter((x) => x.id !== o.id)); setCorrect(correct.filter((c) => c !== o.id)); }}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {options.length < 10 && (
              <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => {
                const free = letters.split("").find((l) => !options.some((o) => o.id === l))!;
                setOptions([...options, { id: free, text: "" }]);
              }}><Plus /> Variant</Button>
            )}
          </div>
        ) : (
          <div>
            <p className="mb-2 text-sm font-medium">Juftliklar <span className="font-normal text-muted">(tinglovchiga o‘ng ustun aralashtirib beriladi)</span></p>
            <div className="space-y-2">
              {pairs.map((p, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <Input value={p.left} onChange={(e) => setPairs(pairs.map((x, j) => (j === i ? { ...x, left: e.target.value } : x)))} placeholder="Chap" />
                  <Input value={p.right} onChange={(e) => setPairs(pairs.map((x, j) => (j === i ? { ...x, right: e.target.value } : x)))} placeholder="Mos javob" />
                  <button type="button" aria-label="Juftlikni o‘chirish" className="text-muted hover:text-brick" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
                </div>
              ))}
            </div>
            <Button type="button" variant="ghost" size="sm" className="mt-2" onClick={() => setPairs([...pairs, { left: "", right: "" }])}><Plus /> Juftlik</Button>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button type="button" variant="outline" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" loading={busy}>Saqlash</Button>
        </div>
      </form>
    </Dialog>
  );
}
