"use client";

import { Plus, Search, Upload } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Dialog, ErrorNote, Field, Input, PageLoader, PageTitle, Panel, Select } from "@/components/ui";
import { api, ApiError, upload } from "@/lib/api";
import type { User } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { REGIONS, ROLE_LABEL } from "@/lib/utils";

export default function UsersPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const params = new URLSearchParams({ limit: "200", ...(query && { q: query }), ...(role && { role }) });
  const { data, error, loading, reload } = useData<User[]>(`/admin/users?${params}`);
  const [importOpen, setImportOpen] = useState(false);
  const [edit, setEdit] = useState<User | "new" | null>(null);

  return (
    <>
      <PageTitle
        title="Foydalanuvchilar"
        sub="Tinglovchilar, trenerlar va administratorlar"
        actions={
          <>
            <Button variant="outline" onClick={() => setImportOpen(true)}><Upload /> Excel/CSV import</Button>
            <Button onClick={() => setEdit("new")}><Plus /> Foydalanuvchi</Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="F.I.Sh., telefon, email yoki maktab" className="pl-9" aria-label="Qidirish" />
        </div>
        <Select value={role} onChange={(e) => setRole(e.target.value)} className="w-44" aria-label="Rol">
          <option value="">Barcha rollar</option>
          {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
      </div>
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? <PageLoader /> : (
        <Panel className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="px-4 py-2.5 font-medium">F.I.Sh.</th>
                <th className="px-4 py-2.5 font-medium">Aloqa</th>
                <th className="px-4 py-2.5 font-medium">Hudud / maktab</th>
                <th className="px-4 py-2.5 font-medium">Rol</th>
                <th className="px-4 py-2.5 text-right font-medium">Ball</th>
              </tr>
            </thead>
            <tbody>
              {data?.map((u) => (
                <tr key={u.id} onClick={() => setEdit(u)} className="cursor-pointer border-b border-line/70 hover:bg-paper">
                  <td className="px-4 py-2.5 font-medium">
                    {u.full_name} {!u.is_active && <Badge tone="brick">Bloklangan</Badge>}
                  </td>
                  <td className="px-4 py-2.5 text-muted">{u.phone ?? u.email}</td>
                  <td className="px-4 py-2.5 text-muted">{[u.region, u.school].filter(Boolean).join(", ")}</td>
                  <td className="px-4 py-2.5"><Badge tone={u.role === "learner" ? "neutral" : "board"}>{ROLE_LABEL[u.role]}</Badge></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{u.points}</td>
                </tr>
              ))}
              {data?.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-muted">Hech kim topilmadi</td></tr>}
            </tbody>
          </table>
        </Panel>
      )}
      <ImportDialog open={importOpen} onClose={() => { setImportOpen(false); reload(); }} />
      {edit && <UserDialog user={edit === "new" ? null : edit} onClose={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [pwd, setPwd] = useState("12345678");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: number; errors: string[] } | null>(null);

  const run = async () => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    fd.append("default_password", pwd);
    setBusy(true);
    try {
      setResult(await upload(`/admin/users/import`, fd));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Import bajarilmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={() => { setResult(null); setFile(null); onClose(); }} title="O‘qituvchilarni ommaviy qo‘shish" wide>
      <p className="text-sm text-muted">
        Birinchi qator ustun nomlari bo‘lsin: <b>F.I.Sh.</b>, <b>Telefon</b>, Email, Hudud, Maktab, Fan, Guruh, Parol.
        Telefon yoki email bo‘yicha mavjud foydalanuvchi yangilanadi, yangilari qo‘shiladi. Guruh ustuni bo‘lsa,
        foydalanuvchi o‘sha guruhga qo‘shiladi va guruh kurslariga yoziladi.
      </p>
      <div className="mt-4 space-y-4">
        <Field label="Fayl (.xlsx yoki .csv)"><input type="file" accept=".xlsx,.csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" /></Field>
        <Field label="Boshlang‘ich parol" hint="Faylda parol ustuni bo‘lmasa shu parol beriladi"><Input value={pwd} onChange={(e) => setPwd(e.target.value)} minLength={6} /></Field>
        <Button onClick={run} loading={busy} disabled={!file}>Import qilish</Button>
        {result && (
          <div className="rounded-lg bg-paper p-4 text-sm">
            <p><b>{result.created}</b> ta qo‘shildi, <b>{result.updated}</b> ta yangilandi, <b>{result.skipped}</b> ta o‘tkazib yuborildi.</p>
            {result.errors.length > 0 && <ul className="mt-2 list-disc pl-5 text-brick">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul>}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function UserDialog({ user, onClose }: { user: User | null; onClose: () => void }) {
  const [f, setF] = useState({
    full_name: user?.full_name ?? "", phone: user?.phone ?? "", email: user?.email ?? "", role: user?.role ?? "learner",
    region: user?.region ?? "", school: user?.school ?? "", subject: user?.subject ?? "", password: "", is_active: user?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(f)) if (v !== "" || (user && k !== "password")) body[k] = v === "" ? null : v;
    try {
      await api(user ? `/admin/users/${user.id}` : "/admin/users", { method: user ? "PATCH" : "POST", body });
      toast.success("Saqlandi");
      onClose();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onClose={onClose} title={user ? user.full_name : "Yangi foydalanuvchi"}>
      <form onSubmit={save} className="space-y-3">
        <Field label="F.I.Sh."><Input required value={f.full_name} onChange={set("full_name")} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Telefon"><Input value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={set("email")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Rol">
            <Select value={f.role} onChange={set("role")}>
              {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Hudud">
            <Select value={f.region} onChange={set("region")}>
              <option value="">—</option>
              {REGIONS.map((r) => <option key={r}>{r}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Maktab"><Input value={f.school} onChange={set("school")} /></Field>
          <Field label="Fan"><Input value={f.subject} onChange={set("subject")} /></Field>
        </div>
        <Field label={user ? "Yangi parol (ixtiyoriy)" : "Parol"}><Input type="password" required={!user} minLength={6} value={f.password} onChange={set("password")} /></Field>
        {user && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={!f.is_active} onChange={(e) => setF({ ...f, is_active: !e.target.checked })} className="size-4 accent-[#b93c27]" />
            Akkauntni bloklash
          </label>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>Bekor qilish</Button>
          <Button type="submit" loading={busy}>Saqlash</Button>
        </div>
      </form>
    </Dialog>
  );
}
