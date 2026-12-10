"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, Empty, ErrorNote, Field, Input, PageLoader, PageTitle, Panel, Textarea } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { CourseCard } from "@/lib/types";
import { useData } from "@/lib/use-data";

export default function AdminCoursesPage() {
  const { data, error, loading, reload } = useData<CourseCard[]>("/admin/courses");
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ title: "", description: "", hours_count: 36 });
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const c = await api<CourseCard>("/admin/courses", { method: "POST", body: f });
      router.push(`/admin/courses/${c.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yaratib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageTitle title="Kurslar" sub="Kurs, modul va darslarni yaratish va tartiblash" actions={<Button onClick={() => setOpen(true)}><Plus /> Yangi kurs</Button>} />
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? <PageLoader /> : data?.length ? (
        <Panel className="divide-y divide-line">
          {data.map((c) => (
            <Link key={c.id} href={`/admin/courses/${c.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3.5 hover:bg-paper">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{c.title}</p>
                <p className="text-sm text-muted">{c.lessons_count} dars, {c.hours_count} soat{c.author_name && `, ${c.author_name}`}</p>
              </div>
              {c.is_published ? <Badge tone="board">Nashr etilgan</Badge> : <Badge tone="marker">Qoralama</Badge>}
              {!c.is_open && <Badge>Guruhlar uchun</Badge>}
            </Link>
          ))}
        </Panel>
      ) : (
        <Empty title="Hali kurs yo‘q" action={<Button onClick={() => setOpen(true)}><Plus /> Birinchi kursni yaratish</Button>} />
      )}

      <Dialog open={open} onClose={() => setOpen(false)} title="Yangi kurs">
        <form onSubmit={create} className="space-y-4">
          <Field label="Kurs nomi"><Input required minLength={3} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Qisqacha tavsif"><Textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
          <Field label="Akademik soat"><Input type="number" min={0} value={f.hours_count} onChange={(e) => setF({ ...f, hours_count: Number(e.target.value) })} /></Field>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Bekor qilish</Button>
            <Button type="submit" loading={busy}>Kursni yaratish</Button>
          </div>
        </form>
      </Dialog>
    </>
  );
}
