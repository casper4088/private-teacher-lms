"use client";

import { FileText, Trash2, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { api, ApiError, upload } from "@/lib/api";
import type { Material, ModuleOut } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { formatBytes, formatDuration } from "@/lib/utils";
import { Badge, Button, Dialog, Field, Input, Select, Spinner, Switch, Textarea } from "../ui";

interface LessonAdmin {
  id: number;
  module_id: number;
  title: string;
  description: string;
  duration_sec: number;
  min_watch_percent: number;
  is_locked_by_prev: boolean;
  video_status: string;
  video_error: string | null;
  has_video: boolean;
  has_assignment: boolean;
  assignment_task: string | null;
  assignment_due_at: string | null;
  materials: Material[];
}

export function LessonEditor({ lessonId, modules, onClose }: { lessonId: number; modules: ModuleOut[]; onClose: () => void }) {
  const { data: l, reload } = useData<LessonAdmin>(`/admin/lessons/${lessonId}`);
  const [f, setF] = useState<Partial<LessonAdmin>>({});
  const [busy, setBusy] = useState(false);
  const [videoPct, setVideoPct] = useState<number | null>(null);
  const [matTitle, setMatTitle] = useState("");
  const [matFile, setMatFile] = useState<File | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed the form once data arrives
    if (l) setF({ ...l, assignment_due_at: l.assignment_due_at?.slice(0, 10) ?? "" });
  }, [l]);

  // poll while FFmpeg is converting
  useEffect(() => {
    if (l?.video_status !== "processing") return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [l?.video_status, reload]);

  if (!l) return <Dialog open onClose={onClose} title="Dars"><Spinner /></Dialog>;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/lessons/${lessonId}`, {
        method: "PATCH",
        body: {
          title: f.title, description: f.description, module_id: f.module_id, min_watch_percent: f.min_watch_percent,
          is_locked_by_prev: f.is_locked_by_prev, has_assignment: f.has_assignment, assignment_task: f.assignment_task || null,
          assignment_due_at: f.assignment_due_at ? new Date(f.assignment_due_at + "T23:59:00").toISOString() : null,
          ...(l.has_video ? {} : { duration_sec: f.duration_sec }),
        },
      });
      toast.success("Dars saqlandi");
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const uploadVideo = async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    setVideoPct(0);
    try {
      await upload(`/admin/lessons/${lessonId}/upload-video`, fd, setVideoPct);
      toast.success("Video yuklandi. HLS konvertatsiya boshlandi.");
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Video yuklanmadi");
    } finally {
      setVideoPct(null);
    }
  };

  const addMaterial = async () => {
    if (!matFile) return;
    const fd = new FormData();
    fd.append("title", matTitle || matFile.name.replace(/\.[^.]+$/, ""));
    fd.append("file", matFile);
    try {
      await upload(`/admin/lessons/${lessonId}/materials`, fd);
      setMatFile(null);
      setMatTitle("");
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yuklab bo‘lmadi");
    }
  };

  const del = async () => {
    if (!confirm("Dars o‘chirilsinmi?")) return;
    await api(`/admin/lessons/${lessonId}`, { method: "DELETE" });
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title="Darsni tahrirlash" wide>
      <div className="space-y-6">
        <section className="rounded-lg bg-paper p-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">Video</p>
            {l.video_status === "ready" && <Badge tone="board">Tayyor, {formatDuration(l.duration_sec)}</Badge>}
            {l.video_status === "processing" && <Badge tone="marker"><Spinner className="size-3" /> 360p, 720p, 1080p ga o‘girilmoqda</Badge>}
            {l.video_status === "failed" && <Badge tone="brick">Xato</Badge>}
          </div>
          {l.video_error && <p className="mt-1 text-xs text-brick">{l.video_error}</p>}
          <label className="mt-3 flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-line bg-surface p-3 text-sm hover:border-board">
            <Upload className="size-4 text-board" />
            {videoPct !== null ? `Yuklanmoqda: ${videoPct}%` : l.has_video ? "Videoni almashtirish (MP4, MOV, MKV, WEBM)" : "Video yuklash (MP4, MOV, MKV, WEBM)"}
            <input type="file" accept="video/*" className="sr-only" disabled={videoPct !== null} onChange={(e) => e.target.files?.[0] && uploadVideo(e.target.files[0])} />
          </label>
        </section>

        <form onSubmit={save} className="space-y-4">
          <Field label="Dars nomi"><Input value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value })} required /></Field>
          <Field label="Tavsif"><Textarea value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Modul">
              <Select value={f.module_id} onChange={(e) => setF({ ...f, module_id: Number(e.target.value) })}>
                {modules.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </Select>
            </Field>
            <Field label="Minimal ko‘rish, %"><Input type="number" min={1} max={100} value={f.min_watch_percent ?? 85} onChange={(e) => setF({ ...f, min_watch_percent: Number(e.target.value) })} /></Field>
            {!l.has_video && (
              <Field label="Davomiylik, soniya"><Input type="number" min={0} value={f.duration_sec ?? 0} onChange={(e) => setF({ ...f, duration_sec: Number(e.target.value) })} /></Field>
            )}
          </div>
          <Switch checked={!!f.is_locked_by_prev} onChange={(v) => setF({ ...f, is_locked_by_prev: v })} label="Oldingi dars yakunlanmaguncha qulflangan" />
          <Switch checked={!!f.has_assignment} onChange={(v) => setF({ ...f, has_assignment: v })} label="Amaliy topshiriq bor" />
          {f.has_assignment && (
            <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
              <Field label="Topshiriq matni"><Textarea value={f.assignment_task ?? ""} onChange={(e) => setF({ ...f, assignment_task: e.target.value })} /></Field>
              <Field label="Muddat"><Input type="date" value={f.assignment_due_at ?? ""} onChange={(e) => setF({ ...f, assignment_due_at: e.target.value })} /></Field>
            </div>
          )}

          <section>
            <p className="mb-2 text-sm font-medium">Materiallar</p>
            <ul className="space-y-1">
              {l.materials.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-md bg-paper px-3 py-2 text-sm">
                  <FileText className="size-4 text-board" />
                  <a href={m.download_url ?? "#"} target="_blank" rel="noreferrer" className="flex-1 truncate hover:underline">{m.title}</a>
                  <span className="text-xs uppercase text-muted">{m.file_type}, {formatBytes(m.size_bytes)}</span>
                  <button type="button" aria-label="O‘chirish" className="text-muted hover:text-brick" onClick={async () => { await api(`/admin/materials/${m.id}`, { method: "DELETE" }); reload(); }}>
                    <Trash2 className="size-4" />
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-wrap gap-2">
              <Input value={matTitle} onChange={(e) => setMatTitle(e.target.value)} placeholder="Material nomi" className="min-w-40 flex-1" />
              <input type="file" accept=".pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.zip,.txt,.png,.jpg,.jpeg" onChange={(e) => setMatFile(e.target.files?.[0] ?? null)} className="text-sm" />
              <Button type="button" variant="outline" size="sm" disabled={!matFile} onClick={addMaterial}>Qo‘shish</Button>
            </div>
          </section>

          <div className="flex items-center justify-between border-t border-line pt-4">
            <Button type="button" variant="ghost" className="text-brick" onClick={del}><Trash2 /> O‘chirish</Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={onClose}>Yopish</Button>
              <Button type="submit" loading={busy}>Saqlash</Button>
            </div>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
