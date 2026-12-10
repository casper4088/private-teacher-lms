"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, Empty, ErrorNote, Field, Input, PageLoader, PageTitle, Panel, Select, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { Assignment } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { formatDateTime } from "@/lib/utils";

interface Item extends Assignment { user_id: number; user_name: string; lesson_title: string; course_title: string }

const FILTERS = { submitted: "Tekshirilmagan", graded: "Baholangan", returned: "Qaytarilgan", "": "Barchasi" } as const;

export default function AssignmentsPage() {
  const [status, setStatus] = useState<keyof typeof FILTERS>("submitted");
  const { data, error, loading, reload } = useData<Item[]>(`/admin/assignments?status=${status}`);
  const [current, setCurrent] = useState<Item | null>(null);

  return (
    <>
      <PageTitle
        title="Amaliy topshiriqlar"
        sub="Tinglovchilar yuklagan ishlarni 100 ballik tizimda baholang"
        actions={
          <Select value={status} onChange={(e) => setStatus(e.target.value as keyof typeof FILTERS)} className="w-48" aria-label="Holat">
            {Object.entries(FILTERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        }
      />
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? <PageLoader /> : data?.length ? (
        <Panel className="divide-y divide-line">
          {data.map((a) => (
            <button key={a.id} onClick={() => setCurrent(a)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-paper">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{a.user_name}</p>
                <p className="truncate text-sm text-muted">{a.course_title}: {a.lesson_title}</p>
              </div>
              <span className="text-sm text-muted">{formatDateTime(a.created_at)}</span>
              {a.grade !== null ? <Badge tone="board">{a.grade} ball</Badge> : <Badge tone="marker">Kutmoqda</Badge>}
            </button>
          ))}
        </Panel>
      ) : (
        <Empty title="Topshiriqlar yo‘q">{status === "submitted" ? "Hamma topshiriqlar tekshirilgan." : "Bu holatda topshiriq topilmadi."}</Empty>
      )}
      {current && <GradeDialog a={current} onClose={() => { setCurrent(null); reload(); }} />}
    </>
  );
}

function GradeDialog({ a, onClose }: { a: Item; onClose: () => void }) {
  const [grade, setGrade] = useState(a.grade ?? 80);
  const [feedback, setFeedback] = useState(a.feedback ?? "");
  const [busy, setBusy] = useState<string | null>(null);

  const send = async (status: "graded" | "returned") => {
    setBusy(status);
    try {
      await api(`/admin/assignments/${a.id}/grade`, { method: "POST", body: { grade, feedback, status } });
      toast.success(status === "graded" ? "Baholandi" : "Qayta ishlashga qaytarildi");
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Xatolik");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open onClose={onClose} title={`${a.user_name}: topshiriq`}>
      <p className="text-sm text-muted">{a.course_title}: {a.lesson_title}</p>
      <a href={a.download_url ?? "#"} target="_blank" rel="noreferrer" className="mt-3 flex items-center gap-2 rounded-lg border border-line p-3 text-sm hover:border-board">
        <Download className="size-4 text-board" /> {a.file_name}
      </a>
      {a.comment && <p className="mt-3 rounded-lg bg-paper p-3 text-sm"><span className="text-muted">Izoh:</span> {a.comment}</p>}
      <div className="mt-4 space-y-4">
        <Field label="Baho (0–100)"><Input type="number" min={0} max={100} value={grade} onChange={(e) => setGrade(Number(e.target.value))} /></Field>
        <Field label="Fikr-mulohaza"><Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Tinglovchiga ko‘rinadi" /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="outline" loading={busy === "returned"} onClick={() => send("returned")}>Qayta ishlashga qaytarish</Button>
          <Button loading={busy === "graded"} onClick={() => send("graded")}>Baholash</Button>
        </div>
      </div>
    </Dialog>
  );
}
