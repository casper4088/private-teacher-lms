"use client";

import { BadgeCheck, ShieldAlert, ShieldX } from "lucide-react";
import { Logo } from "@/components/AppShell";
import { Spinner } from "@/components/ui";
import { useData } from "@/lib/use-data";
import { cn, formatDate } from "@/lib/utils";

interface VerifyOut {
  valid: boolean;
  status: string;
  serial_number: string;
  full_name: string;
  course_title: string;
  hours_count: number;
  final_score: number;
  issued_at: string;
  organization: string;
}

/** Public page opened from the certificate's QR code. No login. */
export function VerifyView({ uuid }: { uuid: string }) {
  const { data, error, loading } = useData<VerifyOut>(`/verify/${uuid}`);

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-10">
      <Logo className="mb-8" />
      <div className="w-full max-w-lg">
        {loading && !data ? (
          <div className="flex justify-center py-20"><Spinner className="size-7" /></div>
        ) : error || !data ? (
          <div className="rounded-2xl border border-brick/40 bg-surface p-8 text-center">
            <ShieldX className="mx-auto size-12 text-brick" />
            <h1 className="mt-4 text-2xl font-semibold">Sertifikat topilmadi</h1>
            <p className="mt-2 text-muted">
              {error?.status === 404
                ? "Bu tekshiruv kodi bo‘yicha sertifikat reyestrda yo‘q. Hujjat soxta bo‘lishi mumkin."
                : "Tekshiruvni bajarib bo‘lmadi. Internet aloqasini tekshirib, sahifani yangilang."}
            </p>
          </div>
        ) : (
          <div className={cn("overflow-hidden rounded-2xl border-2 bg-surface", data.valid ? "border-board" : "border-brick")}>
            <div className={cn("flex items-center gap-4 p-6 text-white", data.valid ? "bg-board" : "bg-brick")}>
              {data.valid ? <BadgeCheck className="size-12 shrink-0" /> : <ShieldAlert className="size-12 shrink-0" />}
              <div>
                <h1 className="text-2xl font-semibold">{data.valid ? "Haqiqiy" : "Bekor qilingan"}</h1>
                <p className="text-white/85">
                  {data.valid ? "Sertifikat rasmiy reyestrda ro‘yxatdan o‘tgan." : "Bu sertifikat administrator tomonidan bekor qilingan."}
                </p>
              </div>
            </div>
            <dl className="divide-y divide-line">
              <Row label="Sertifikat egasi" value={data.full_name} big />
              <Row label="Kurs" value={data.course_title} />
              <Row label="Seriya raqami" value={data.serial_number} mono />
              <Row label="Berilgan sana" value={formatDate(data.issued_at)} />
              <Row label="O‘quv hajmi" value={`${data.hours_count} akademik soat`} />
              <Row label="Yakuniy natija" value={`${Math.round(data.final_score)}%`} />
              <Row label="Bergan tashkilot" value={data.organization} />
            </dl>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, big, mono }: { label: string; value: string; big?: boolean; mono?: boolean }) {
  return (
    <div className="grid gap-1 px-6 py-3.5 sm:grid-cols-[160px_1fr]">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className={cn("font-medium", big && "text-lg font-semibold", mono && "tabular-nums tracking-wide")}>{value}</dd>
    </div>
  );
}
