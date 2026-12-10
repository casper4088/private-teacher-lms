"use client";

import { closestCenter, DndContext, type DragEndEvent, KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ClipboardList, Eye, GripVertical, Plus, Trash2, Video } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { LessonEditor } from "@/components/admin/LessonEditor";
import { Badge, Button, Dialog, ErrorNote, Field, Input, LinkButton, PageLoader, Panel, Select, Switch, Textarea } from "@/components/ui";
import { api, ApiError, upload } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { CourseDetail, LessonBrief, ModuleOut } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { cn, formatDuration } from "@/lib/utils";

interface QuizAdmin { id: number; title: string; module_id: number | null; is_final: boolean; questions: unknown[]; pass_score: number }

export function CourseEditor({ id }: { id: number }) {
  const { user } = useAuth();
  const router = useRouter();
  const { data: course, error, loading, reload, setData } = useData<CourseDetail>(`/admin/courses/${id}`);
  const { data: quizzes, reload: reloadQuizzes } = useData<QuizAdmin[]>(`/admin/courses/${id}/quizzes`);
  const [editing, setEditing] = useState<number | null>(null);
  const [quizDialog, setQuizDialog] = useState(false);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  if (loading && !course) return <PageLoader />;
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!course) return null;

  const persistOrder = async (modules: ModuleOut[]) => {
    setData({ ...course, modules });
    try {
      const updated = await api<CourseDetail>(`/admin/courses/${id}/reorder`, {
        method: "POST",
        body: { modules: modules.map((m) => ({ id: m.id, lesson_ids: m.lessons.map((l) => l.id) })) },
      });
      setData(updated);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Tartibni saqlab bo‘lmadi");
      reload();
    }
  };

  const onModuleDrag = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = course.modules.map((m) => `m${m.id}`);
    persistOrder(arrayMove(course.modules, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id))));
  };

  const onLessonDrag = (moduleId: number) => (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    persistOrder(
      course.modules.map((m) => {
        if (m.id !== moduleId) return m;
        const ids = m.lessons.map((l) => `l${l.id}`);
        return { ...m, lessons: arrayMove(m.lessons, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over!.id))) };
      }),
    );
  };

  const addModule = async () => {
    const title = prompt("Modul nomi");
    if (!title) return;
    await api(`/admin/courses/${id}/modules`, { method: "POST", body: { title } });
    reload();
  };

  const addLesson = async (moduleId: number) => {
    const title = prompt("Dars nomi");
    if (!title) return;
    const l = await api<{ id: number }>(`/admin/modules/${moduleId}/lessons`, { method: "POST", body: { title } });
    await reload();
    setEditing(l.id);
  };

  const renameModule = async (m: ModuleOut) => {
    const title = prompt("Modul nomi", m.title);
    if (!title || title === m.title) return;
    await api(`/admin/modules/${m.id}`, { method: "PATCH", body: { title } });
    reload();
  };

  const deleteModule = async (m: ModuleOut) => {
    if (!confirm(`«${m.title}» moduli va undagi ${m.lessons.length} ta dars o‘chirilsinmi?`)) return;
    await api(`/admin/modules/${m.id}`, { method: "DELETE" });
    reload();
  };

  const togglePublish = async () => {
    try {
      await api(`/admin/courses/${id}/publish?publish=${!course.is_published}`, { method: "POST" });
      toast.success(course.is_published ? "Kurs nashrdan olindi" : "Kurs nashr etildi");
      reload();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Xatolik");
    }
  };

  const deleteCourse = async () => {
    if (!confirm("Kurs butunlay o‘chirilsinmi? Bu amalni qaytarib bo‘lmaydi.")) return;
    try {
      await api(`/admin/courses/${id}`, { method: "DELETE" });
      router.push("/admin/courses");
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "O‘chirib bo‘lmadi");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mr-auto">
          <Link href="/admin/courses" className="text-sm text-muted hover:text-board">Kurslar</Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{course.title}</h1>
          <div className="mt-2 flex gap-2">
            {course.is_published ? <Badge tone="board">Nashr etilgan</Badge> : <Badge tone="marker">Qoralama</Badge>}
            {course.sequential ? <Badge>Ketma-ket ochiladi</Badge> : <Badge>Erkin rejim</Badge>}
          </div>
        </div>
        <LinkButton href={`/courses/${course.slug}`} variant="outline" target="_blank"><Eye /> Ko‘rish</LinkButton>
        {user?.role === "admin" && (
          <Button variant={course.is_published ? "outline" : "marker"} onClick={togglePublish}>
            {course.is_published ? "Nashrdan olish" : "Nashr etish"}
          </Button>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          <Panel className="p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="font-semibold">Kurs tuzilmasi</h2>
                <p className="text-sm text-muted">Modul va darslarni sudrab tartiblang</p>
              </div>
              <Button size="sm" variant="outline" onClick={addModule}><Plus /> Modul</Button>
            </div>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onModuleDrag}>
              <SortableContext items={course.modules.map((m) => `m${m.id}`)} strategy={verticalListSortingStrategy}>
                <div className="space-y-3">
                  {course.modules.map((m, mi) => (
                    <SortableModule key={m.id} m={m} index={mi} onRename={() => renameModule(m)} onDelete={() => deleteModule(m)} onAddLesson={() => addLesson(m.id)}>
                      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onLessonDrag(m.id)}>
                        <SortableContext items={m.lessons.map((l) => `l${l.id}`)} strategy={verticalListSortingStrategy}>
                          <ul className="space-y-1">
                            {m.lessons.map((l) => <SortableLesson key={l.id} l={l} onOpen={() => setEditing(l.id)} />)}
                          </ul>
                        </SortableContext>
                      </DndContext>
                    </SortableModule>
                  ))}
                  {course.modules.length === 0 && <p className="text-sm text-muted">Birinchi modulni qo‘shing.</p>}
                </div>
              </SortableContext>
            </DndContext>
          </Panel>

          <Panel className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="font-semibold">Testlar</h2>
                <p className="text-sm text-muted">Modul testlari va yakuniy imtihon (sertifikat uchun majburiy)</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => setQuizDialog(true)}><Plus /> Test</Button>
            </div>
            <ul className="divide-y divide-line">
              {quizzes?.map((q) => (
                <li key={q.id}>
                  <Link href={`/admin/quizzes/${q.id}`} className="flex items-center gap-3 py-2.5 hover:text-board">
                    <ClipboardList className="size-4 text-muted" />
                    <span className="flex-1">{q.title}</span>
                    <span className="text-sm text-muted">{q.questions.length} savol</span>
                    {q.is_final ? <Badge tone="marker">Yakuniy</Badge> : <Badge>{course.modules.find((m) => m.id === q.module_id)?.title ?? "Modul"}</Badge>}
                  </Link>
                </li>
              ))}
              {quizzes?.length === 0 && <li className="py-2 text-sm text-muted">Yakuniy imtihonsiz sertifikat berilmaydi. Test qo‘shing.</li>}
            </ul>
          </Panel>
        </div>

        <CourseSettings course={course} onSaved={reload} onDelete={deleteCourse} />
      </div>

      {editing !== null && (
        <LessonEditor lessonId={editing} modules={course.modules} onClose={() => { setEditing(null); reload(); }} />
      )}
      <QuizCreate open={quizDialog} onClose={() => setQuizDialog(false)} courseId={id} modules={course.modules} onCreated={(qid) => { reloadQuizzes(); router.push(`/admin/quizzes/${qid}`); }} />
    </div>
  );
}

function SortableModule({ m, index, children, onRename, onDelete, onAddLesson }: { m: ModuleOut; index: number; children: React.ReactNode; onRename: () => void; onDelete: () => void; onAddLesson: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `m${m.id}` });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("rounded-lg border border-line bg-paper p-3", isDragging && "z-10 shadow-lg")}>
      <div className="mb-2 flex items-center gap-2">
        <button {...attributes} {...listeners} aria-label="Modulni sudrash" className="cursor-grab text-muted active:cursor-grabbing"><GripVertical className="size-4" /></button>
        <button onClick={onRename} className="flex-1 text-left font-medium hover:text-board">{index + 1}-modul. {m.title}</button>
        <Button size="sm" variant="ghost" onClick={onAddLesson}><Plus /> Dars</Button>
        <button onClick={onDelete} aria-label="Modulni o‘chirish" className="text-muted hover:text-brick"><Trash2 className="size-4" /></button>
      </div>
      {children}
      {m.lessons.length === 0 && <p className="px-6 text-sm text-muted">Darslar yo‘q</p>}
    </div>
  );
}

const VIDEO_BADGE: Record<string, { label: string; tone: "board" | "marker" | "brick" | "neutral" }> = {
  ready: { label: "Video tayyor", tone: "board" },
  processing: { label: "Konvertatsiya", tone: "marker" },
  failed: { label: "Video xato", tone: "brick" },
  none: { label: "Video yo‘q", tone: "neutral" },
};

function SortableLesson({ l, onOpen }: { l: LessonBrief; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: `l${l.id}` });
  const vb = VIDEO_BADGE[l.video_status] ?? VIDEO_BADGE.none;
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("flex items-center gap-2 rounded-md bg-surface px-2 py-2", isDragging && "z-10 shadow-lg")}>
      <button {...attributes} {...listeners} aria-label="Darsni sudrash" className="cursor-grab text-muted active:cursor-grabbing"><GripVertical className="size-4" /></button>
      <Video className="size-4 text-muted" />
      <button onClick={onOpen} className="min-w-0 flex-1 truncate text-left text-[15px] hover:text-board">{l.title}</button>
      <span className="hidden text-xs tabular-nums text-muted sm:inline">{formatDuration(l.duration_sec)}</span>
      <Badge tone={vb.tone}>{vb.label}</Badge>
    </li>
  );
}

function CourseSettings({ course, onSaved, onDelete }: { course: CourseDetail; onSaved: () => void; onDelete: () => void }) {
  const [f, setF] = useState({
    title: course.title, slug: course.slug, description: course.description, hours_count: course.hours_count,
    pass_score: course.pass_score, is_open: course.is_open, sequential: course.sequential,
  });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resync form after save/reload
    setF({ title: course.title, slug: course.slug, description: course.description, hours_count: course.hours_count, pass_score: course.pass_score, is_open: course.is_open, sequential: course.sequential });
  }, [course]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/courses/${course.id}`, { method: "PATCH", body: f });
      toast.success("Saqlandi");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const thumb = async (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    try {
      await upload(`/admin/courses/${course.id}/thumbnail`, fd);
      toast.success("Muqova yuklandi");
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yuklab bo‘lmadi");
    }
  };

  return (
    <Panel className="h-fit p-5">
      <h2 className="mb-4 font-semibold">Sozlamalar</h2>
      <form onSubmit={save} className="space-y-4">
        <Field label="Nomi"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Havola (slug)" hint={`/courses/${f.slug}`}><Input value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
        <Field label="Tavsif"><Textarea rows={4} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Akademik soat"><Input type="number" min={0} value={f.hours_count} onChange={(e) => setF({ ...f, hours_count: Number(e.target.value) })} /></Field>
          <Field label="O‘tish bali, %"><Input type="number" min={0} max={100} value={f.pass_score} onChange={(e) => setF({ ...f, pass_score: Number(e.target.value) })} /></Field>
        </div>
        <Switch checked={f.sequential} onChange={(v) => setF({ ...f, sequential: v })} label="Darslar ketma-ket ochilsin" />
        <Switch checked={f.is_open} onChange={(v) => setF({ ...f, is_open: v })} label="Hamma yozila oladi (o‘chirilsa faqat guruhlarga)" />
        <Field label="Muqova rasmi">
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && thumb(e.target.files[0])} className="text-sm" />
        </Field>
        <div className="flex items-center justify-between pt-2">
          <Button type="submit" loading={busy}>Saqlash</Button>
          <Button type="button" variant="ghost" className="text-brick" onClick={onDelete}><Trash2 /> Kursni o‘chirish</Button>
        </div>
      </form>
    </Panel>
  );
}

function QuizCreate({ open, onClose, courseId, modules, onCreated }: { open: boolean; onClose: () => void; courseId: number; modules: ModuleOut[]; onCreated: (id: number) => void }) {
  const [f, setF] = useState({ title: "", target: "final", time_limit_min: 20, pass_score: 70, max_attempts: 3 });
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const isFinal = f.target === "final";
      const q = await api<{ id: number }>(`/admin/courses/${courseId}/quizzes`, {
        method: "POST",
        body: {
          title: f.title || (isFinal ? "Yakuniy imtihon" : "Modul testi"), is_final: isFinal, module_id: isFinal ? null : Number(f.target),
          time_limit_min: f.time_limit_min || null, pass_score: f.pass_score, max_attempts: f.max_attempts || null,
        },
      });
      onClose();
      onCreated(q.id);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yaratib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={onClose} title="Yangi test">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Turi">
          <Select value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}>
            <option value="final">Yakuniy imtihon</option>
            {modules.map((m) => <option key={m.id} value={m.id}>Modul testi: {m.title}</option>)}
          </Select>
        </Field>
        <Field label="Nomi"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder={f.target === "final" ? "Yakuniy imtihon" : "Modul testi"} /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="Vaqt, daq"><Input type="number" min={0} value={f.time_limit_min} onChange={(e) => setF({ ...f, time_limit_min: Number(e.target.value) })} /></Field>
          <Field label="O‘tish, %"><Input type="number" min={0} max={100} value={f.pass_score} onChange={(e) => setF({ ...f, pass_score: Number(e.target.value) })} /></Field>
          <Field label="Urinishlar"><Input type="number" min={0} value={f.max_attempts} onChange={(e) => setF({ ...f, max_attempts: Number(e.target.value) })} /></Field>
        </div>
        <p className="text-xs text-muted">0 qiymat cheklov yo‘qligini bildiradi.</p>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" loading={busy}>Testni yaratish</Button>
        </div>
      </form>
    </Dialog>
  );
}
