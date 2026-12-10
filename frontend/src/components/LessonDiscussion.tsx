"use client";

import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { cn, formatDateTime, formatDuration } from "@/lib/utils";
import { Badge, Button, Spinner, Textarea } from "./ui";

interface Note { id: number; text: string; position_sec: number | null; created_at: string }
interface Comment { id: number; text: string; parent_id: number | null; user_name: string; user_role: string; created_at: string }

export function LessonDiscussion({ lessonId, mode }: { lessonId: number; mode: "notes" | "qa" }) {
  return mode === "notes" ? <Notes lessonId={lessonId} /> : <QA lessonId={lessonId} />;
}

function Notes({ lessonId }: { lessonId: number }) {
  const { data, loading, reload } = useData<Note[]>(`/lessons/${lessonId}/notes`);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    const v = document.querySelector("video");
    try {
      await api(`/lessons/${lessonId}/notes`, { method: "POST", body: { text, position_sec: v ? Math.floor(v.currentTime) : null } });
      setText("");
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={add} className="space-y-2">
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Faqat o‘zingiz ko‘radigan eslatma. Videoning joriy vaqti ham saqlanadi." />
        <Button type="submit" size="sm" loading={busy}>Eslatmani saqlash</Button>
      </form>
      {loading && !data ? <Spinner /> : (
        <ul className="space-y-2">
          {data?.map((n) => (
            <li key={n.id} className="flex gap-3 rounded-lg border border-line bg-surface p-3">
              {n.position_sec !== null && (
                <button
                  className="h-fit rounded bg-marker-soft px-1.5 py-0.5 text-xs font-semibold tabular-nums"
                  onClick={() => {
                    const v = document.querySelector("video");
                    if (v) v.currentTime = n.position_sec!;
                  }}
                  title="Videoning shu joyiga o‘tish"
                >
                  {formatDuration(n.position_sec)}
                </button>
              )}
              <p className="flex-1 whitespace-pre-line text-sm">{n.text}</p>
              <button
                aria-label="O‘chirish"
                className="text-muted hover:text-brick"
                onClick={async () => {
                  await api(`/notes/${n.id}`, { method: "DELETE" });
                  reload();
                }}
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function QA({ lessonId }: { lessonId: number }) {
  const { data, loading, reload } = useData<Comment[]>(`/lessons/${lessonId}/comments`);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try {
      await api(`/lessons/${lessonId}/comments`, { method: "POST", body: { text, parent_id: replyTo?.id ?? null } });
      setText("");
      setReplyTo(null);
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yuborib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const roots = data?.filter((c) => !c.parent_id) ?? [];
  const replies = (id: number) => data?.filter((c) => c.parent_id === id) ?? [];

  return (
    <div className="space-y-4">
      <form onSubmit={send} className="space-y-2">
        {replyTo && (
          <p className="text-sm text-muted">
            {replyTo.user_name}ga javob{" "}
            <button type="button" className="text-board underline" onClick={() => setReplyTo(null)}>bekor qilish</button>
          </p>
        )}
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Dars bo‘yicha savolingizni yozing. Trener va boshqa tinglovchilar javob berishi mumkin." />
        <Button type="submit" size="sm" loading={busy}>{replyTo ? "Javob yuborish" : "Savol yuborish"}</Button>
      </form>
      {loading && !data ? <Spinner /> : roots.length === 0 ? (
        <p className="text-sm text-muted">Hali savollar yo‘q.</p>
      ) : (
        <ul className="space-y-3">
          {roots.map((c) => (
            <li key={c.id} className="rounded-lg border border-line bg-surface p-3">
              <CommentBody c={c} />
              <button className="mt-1 text-xs font-medium text-board" onClick={() => setReplyTo(c)}>Javob berish</button>
              {replies(c.id).length > 0 && (
                <ul className="mt-3 space-y-2 border-l-2 border-board-soft pl-3">
                  {replies(c.id).map((r) => <li key={r.id}><CommentBody c={r} /></li>)}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CommentBody({ c }: { c: Comment }) {
  const staff = c.user_role !== "learner";
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <span className={cn("font-semibold", staff && "text-board")}>{c.user_name}</span>
        {staff && <Badge tone="board">{c.user_role === "admin" ? "Admin" : "Trener"}</Badge>}
        <span className="text-xs text-muted">{formatDateTime(c.created_at)}</span>
      </p>
      <p className="mt-1 whitespace-pre-line text-[15px]">{c.text}</p>
    </div>
  );
}
