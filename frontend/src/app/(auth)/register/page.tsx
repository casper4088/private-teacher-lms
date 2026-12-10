"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, ErrorNote, Field, Input, Select } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { REGIONS } from "@/lib/utils";

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [f, setF] = useState({ full_name: "", phone: "", email: "", password: "", region: "", school: "", subject: "" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.phone && !f.email) {
      setError("Telefon raqam yoki email kiriting");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ""));
      await register(body);
      router.replace("/courses");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ro‘yxatdan o‘tib bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="text-xl font-semibold">Ro‘yxatdan o‘tish</h1>
      <p className="mt-1 text-sm text-muted">Sertifikatda F.I.Sh. aynan shu ko‘rinishda yoziladi.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {error && <ErrorNote message={error} />}
        <Field label="F.I.Sh.">
          <Input required minLength={3} value={f.full_name} onChange={set("full_name")} placeholder="Karimova Aziza Rustamovna" autoComplete="name" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Telefon">
            <Input type="tel" value={f.phone} onChange={set("phone")} placeholder="90 123 45 67" autoComplete="tel" />
          </Field>
          <Field label="Email">
            <Input type="email" value={f.email} onChange={set("email")} placeholder="ixtiyoriy" autoComplete="email" />
          </Field>
        </div>
        <Field label="Parol" hint="Kamida 6 ta belgi">
          <Input type="password" required minLength={6} value={f.password} onChange={set("password")} autoComplete="new-password" />
        </Field>
        <Field label="Hudud">
          <Select value={f.region} onChange={set("region")}>
            <option value="">Tanlang</option>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </Select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Maktab">
            <Input value={f.school} onChange={set("school")} placeholder="25-maktab" />
          </Field>
          <Field label="Fan">
            <Input value={f.subject} onChange={set("subject")} placeholder="Matematika" />
          </Field>
        </div>
        <Button type="submit" className="w-full" size="lg" loading={busy}>Ro‘yxatdan o‘tish</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted">
        Akkauntingiz bormi? <Link href="/login" className="font-semibold text-board hover:underline">Kirish</Link>
      </p>
    </>
  );
}
