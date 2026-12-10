"use client";

import { FileText, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge, Button, Field, Input, PageLoader, PageTitle, Panel, Textarea } from "@/components/ui";
import { api, ApiError, upload } from "@/lib/api";
import type { Certificate } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { formatDate } from "@/lib/utils";

interface CertSettings { serial_prefix: string; organization_name: string; signer_name: string; signer_title: string; extra_text: string | null; has_signature: boolean; has_seal: boolean }

export default function AdminCertificatesPage() {
  const { data: s, reload: reloadSettings } = useData<CertSettings>("/admin/certificates/settings");
  const [f, setF] = useState<Partial<CertSettings>>({});
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data: list, loading, reload } = useData<(Certificate & { full_name: string })[]>(`/admin/certificates${query ? `?q=${encodeURIComponent(query)}` : ""}`);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- seed form
    if (s) setF(s);
  }, [s]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api("/admin/certificates/settings", {
        method: "PATCH",
        body: { serial_prefix: f.serial_prefix, organization_name: f.organization_name, signer_name: f.signer_name, signer_title: f.signer_title, extra_text: f.extra_text || null },
      });
      toast.success("Shablon sozlamalari saqlandi");
      reloadSettings();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Saqlab bo‘lmadi");
    }
  };

  const uploadAsset = async (kind: "signature" | "seal", file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    try {
      await upload(`/admin/certificates/settings/${kind}`, fd);
      toast.success(kind === "seal" ? "Muhr yuklandi" : "Imzo yuklandi");
      reloadSettings();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Yuklab bo‘lmadi");
    }
  };

  const preview = async () => {
    const res = await api<Response>("/admin/certificates/preview", { raw: true });
    window.open(URL.createObjectURL(await res.blob()), "_blank");
  };

  const toggleRevoke = async (c: Certificate) => {
    const revoke = c.status === "valid";
    if (revoke && !confirm(`${c.serial_number} bekor qilinsinmi? Tekshiruv sahifasi «Bekor qilingan» deb ko‘rsatadi.`)) return;
    await api(`/admin/certificates/${c.id}/revoke?revoke=${revoke}`, { method: "POST" });
    reload();
  };

  return (
    <>
      <PageTitle title="Sertifikatlar" sub="Shablon rekvizitlari va berilgan sertifikatlar reyestri" />
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div>
          <div className="relative mb-3 max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Seriya raqami yoki F.I.Sh." className="pl-9" aria-label="Qidirish" />
          </div>
          {loading && !list ? <PageLoader /> : (
            <Panel className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-muted">
                    <th className="px-4 py-2.5 font-medium">Seriya</th>
                    <th className="px-4 py-2.5 font-medium">Egasi</th>
                    <th className="px-4 py-2.5 font-medium">Kurs</th>
                    <th className="px-4 py-2.5 font-medium">Sana</th>
                    <th className="px-4 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {list?.map((c) => (
                    <tr key={c.id} className="border-b border-line/70">
                      <td className="px-4 py-2.5 font-medium tabular-nums"><a href={c.verify_url} target="_blank" rel="noreferrer" className="hover:underline">{c.serial_number}</a></td>
                      <td className="px-4 py-2.5">{c.full_name}</td>
                      <td className="px-4 py-2.5 text-muted">{c.course_title}</td>
                      <td className="px-4 py-2.5 text-muted">{formatDate(c.issued_at)}</td>
                      <td className="px-4 py-2.5 text-right">
                        {c.status === "revoked" && <Badge tone="brick" className="mr-2">Bekor</Badge>}
                        <Button size="sm" variant="ghost" onClick={() => toggleRevoke(c)}>{c.status === "valid" ? "Bekor qilish" : "Tiklash"}</Button>
                      </td>
                    </tr>
                  ))}
                  {list?.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-muted">Sertifikatlar yo‘q</td></tr>}
                </tbody>
              </table>
            </Panel>
          )}
        </div>

        <Panel className="h-fit p-5">
          <h2 className="mb-4 font-semibold">Shablon sozlamalari</h2>
          <form onSubmit={save} className="space-y-3">
            <Field label="Seriya prefiksi" hint={`Namuna: ${f.serial_prefix || "PKM"}-${new Date().getFullYear()}-00001`}>
              <Input value={f.serial_prefix ?? ""} onChange={(e) => setF({ ...f, serial_prefix: e.target.value.toUpperCase() })} pattern="[A-Z0-9]{1,10}" />
            </Field>
            <Field label="Tashkilot nomi"><Input value={f.organization_name ?? ""} onChange={(e) => setF({ ...f, organization_name: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Imzolovchi lavozimi"><Input value={f.signer_title ?? ""} onChange={(e) => setF({ ...f, signer_title: e.target.value })} /></Field>
              <Field label="Imzolovchi F.I.Sh."><Input value={f.signer_name ?? ""} onChange={(e) => setF({ ...f, signer_name: e.target.value })} /></Field>
            </div>
            <Field label="Qo‘shimcha matn"><Textarea value={f.extra_text ?? ""} onChange={(e) => setF({ ...f, extra_text: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <label className="cursor-pointer rounded-lg border border-dashed border-line p-3 text-center hover:border-board">
                Imzo rasmi {s?.has_signature && "✓"}
                <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadAsset("signature", e.target.files[0])} />
              </label>
              <label className="cursor-pointer rounded-lg border border-dashed border-line p-3 text-center hover:border-board">
                Muhr rasmi {s?.has_seal && "✓"}
                <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => e.target.files?.[0] && uploadAsset("seal", e.target.files[0])} />
              </label>
            </div>
            <p className="text-xs text-muted">Shaffof fonli PNG tavsiya etiladi. O‘zgarishlar yangi beriladigan sertifikatlarga qo‘llanadi.</p>
            <div className="flex gap-2 pt-1">
              <Button type="submit">Saqlash</Button>
              <Button type="button" variant="outline" onClick={preview}><FileText /> Namuna PDF</Button>
            </div>
          </form>
        </Panel>
      </div>
    </>
  );
}
