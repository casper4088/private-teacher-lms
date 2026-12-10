"use client";

import { Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, Empty, Field, Input, PageLoader, PageTitle, Panel, Select } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { CourseCard, User } from "@/lib/types";
import { useData } from "@/lib/use-data";

interface Group { id: number; name: string; description: string | null; members_count: number; course_ids: number[] }

export default function GroupsPage() {
  const { data, loading, reload } = useData<Group[]>("/admin/groups");
  const { data: courses } = useData<CourseCard[]>("/admin/courses");
  const [open, setOpen] = useState<Group | null>(null);
  const [name, setName] = useState("");

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/admin/groups", { method: "POST", body: { name } });
      setName("");
      reload();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Xatolik");
    }
  };

  return (
    <>
      <PageTitle title="Guruhlar" sub="Guruhga kurs biriktirilsa, barcha a’zolar unga avtomatik yoziladi" />
      <form onSubmit={create} className="mb-4 flex max-w-md gap-2">
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Yangi guruh nomi, masalan Samarqand-2026" required />
        <Button type="submit"><Plus /> Qo‘shish</Button>
      </form>
      {loading && !data ? <PageLoader /> : data?.length ? (
        <Panel className="divide-y divide-line">
          {data.map((g) => (
            <button key={g.id} onClick={() => setOpen(g)} className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left hover:bg-paper">
              <span className="flex-1 font-medium">{g.name}</span>
              <span className="text-sm text-muted">{g.members_count} a’zo</span>
              {g.course_ids.map((id) => <Badge key={id} tone="board">{courses?.find((c) => c.id === id)?.title ?? `#${id}`}</Badge>)}
            </button>
          ))}
        </Panel>
      ) : <Empty title="Guruhlar yo‘q">Guruhlar Excel import paytida ham avtomatik yaratiladi.</Empty>}
      {open && <GroupDialog g={open} courses={courses ?? []} onClose={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function GroupDialog({ g, courses, onClose }: { g: Group; courses: CourseCard[]; onClose: () => void }) {
  const { data: members, reload } = useData<User[]>(`/admin/groups/${g.id}/members`);
  const [group, setGroup] = useState(g);
  const [q, setQ] = useState("");
  const { data: found } = useData<User[]>(q.length >= 2 ? `/admin/users?q=${encodeURIComponent(q)}&limit=8` : null);
  const [courseId, setCourseId] = useState("");

  const addMember = async (u: User) => {
    setGroup(await api<Group>(`/admin/groups/${g.id}/members`, { method: "POST", body: { user_ids: [u.id] } }));
    setQ("");
    reload();
  };
  const removeMember = async (u: User) => {
    setGroup(await api<Group>(`/admin/groups/${g.id}/members/${u.id}`, { method: "DELETE" }));
    reload();
  };
  const assign = async () => {
    if (!courseId) return;
    setGroup(await api<Group>(`/admin/groups/${g.id}/courses/${courseId}`, { method: "POST" }));
    toast.success("Kurs biriktirildi, a’zolar yozildi");
    setCourseId("");
  };
  const unassign = async (id: number) => setGroup(await api<Group>(`/admin/groups/${g.id}/courses/${id}`, { method: "DELETE" }));

  return (
    <Dialog open onClose={onClose} title={g.name} wide>
      <section>
        <p className="mb-2 font-medium">Biriktirilgan kurslar</p>
        <div className="flex flex-wrap gap-2">
          {group.course_ids.map((id) => (
            <Badge key={id} tone="board">
              {courses.find((c) => c.id === id)?.title ?? `#${id}`}
              <button aria-label="Olib tashlash" onClick={() => unassign(id)}><X className="size-3" /></button>
            </Badge>
          ))}
        </div>
        <div className="mt-2 flex gap-2">
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="Kurs">
            <option value="">Kurs tanlang</option>
            {courses.filter((c) => !group.course_ids.includes(c.id)).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </Select>
          <Button onClick={assign} disabled={!courseId}>Biriktirish</Button>
        </div>
      </section>
      <section className="mt-6">
        <p className="mb-2 font-medium">A’zolar ({group.members_count})</p>
        <Field label="Qo‘shish">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism, telefon yoki email bo‘yicha qidiring" />
        </Field>
        {found && q.length >= 2 && (
          <ul className="mt-1 rounded-lg border border-line">
            {found.map((u) => (
              <li key={u.id}><button onClick={() => addMember(u)} className="w-full px-3 py-2 text-left text-sm hover:bg-paper">{u.full_name} <span className="text-muted">{u.phone ?? u.email}</span></button></li>
            ))}
          </ul>
        )}
        <ul className="mt-3 max-h-64 divide-y divide-line overflow-y-auto">
          {members?.map((u) => (
            <li key={u.id} className="flex items-center justify-between py-2 text-sm">
              <span>{u.full_name} <span className="text-muted">{u.school}</span></span>
              <button aria-label="Guruhdan chiqarish" className="text-muted hover:text-brick" onClick={() => removeMember(u)}><X className="size-4" /></button>
            </li>
          ))}
        </ul>
      </section>
    </Dialog>
  );
}
