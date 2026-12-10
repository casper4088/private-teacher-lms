"use client";

import { FileUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ApiError, upload } from "@/lib/api";
import type { LessonDetail } from "@/lib/types";
import { formatDate, formatDateTime } from "@/lib/utils";
import { Badge, Button, Panel, Textarea } from "./ui";

const STATUS: Record<string, { label: string; tone: "board" | "marker" | "brick" }> = {
  submitted: { label: "Tekshirilmoqda", tone: "marker" },
  graded: { label: "Baholandi", tone: "board" },
  returned: { label: "Qayta ishlash kerak", tone: "brick" },
};

export function AssignmentBox({ lesson, onSubmitted }: { lesson: LessonDetail; onSubmitted: () => void }) {
  const a = lesson.assignment;
  const [file, setFile] = useState<File | null>(null);
  const [comment, setComment] = useState("");
  const [pct, setPct] = useState<number | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    if (comment) fd.append("comment", comment);
    setPct(0);
    try {
      await upload(`/lessons/${lesson.id}/assignment`, fd, setPct);
      toast.success("Topshiriq yuborildi");
      setFile(null);
      setComment("");
      onSubmitted();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yuborib bo‘lmadi");
    } finally {
      setPct(null);
    }
  };

  return (
    <Panel className="p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">Amaliy topshiriq</h2>
        {a && <Badge tone={STATUS[a.status].tone}>{STATUS[a.status].label}</Badge>}
        {lesson.assignment_due_at && <span className="ml-auto text-sm text-muted">Muddat: {formatDate(lesson.assignment_due_at)}</span>}
      </div>
      {lesson.assignment_task && <p className="mt-2 max-w-[70ch] whitespace-pre-line text-[15px] leading-relaxed">{lesson.assignment_task}</p>}

      {a && (
        <div className="mt-4 rounded-lg bg-paper p-4 text-sm">
          <p>
            Yuborilgan fayl:{" "}
            <a href={a.download_url ?? "#"} className="font-medium text-board underline" target="_blank" rel="noreferrer">{a.file_name}</a>{" "}
            <span className="text-muted">({formatDateTime(a.created_at)})</span>
          </p>
          {a.grade !== null && <p className="mt-2 text-base font-semibold">Baho: {a.grade} / 100</p>}
          {a.feedback && <p className="mt-1 whitespace-pre-line"><span className="text-muted">Trener izohi:</span> {a.feedback}</p>}
        </div>
      )}

      {(!a || a.status !== "graded") && (
        <form onSubmit={submit} className="mt-4 space-y-3">
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed border-line p-4 hover:border-board">
            <FileUp className="size-5 text-board" />
            <span className="text-sm">{file ? file.name : a ? "Yangi faylni tanlang (oldingisi almashtiriladi)" : "Faylni tanlang: PDF, DOCX, PPTX, ZIP (50 MB gacha)"}</span>
            <input type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.zip,.rar,.jpg,.jpeg,.png,.txt" />
          </label>
          <Textarea value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Trener uchun izoh (ixtiyoriy)" />
          <Button type="submit" disabled={!file} loading={pct !== null}>
            {pct !== null ? `Yuklanmoqda ${pct}%` : "Topshiriqni yuborish"}
          </Button>
        </form>
      )}
    </Panel>
  );
}
