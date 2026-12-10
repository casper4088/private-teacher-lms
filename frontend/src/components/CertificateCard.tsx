"use client";

import { Copy, Download, ExternalLink, Share2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import type { Certificate } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { Badge, Button } from "./ui";

export function CertificateCard({ c }: { c: Certificate }) {
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const { url } = await api<{ url: string }>(`/certificates/${c.id}/download`);
      window.location.href = url;
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Yuklab bo‘lmadi");
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    const data = { title: `Sertifikat ${c.serial_number}`, text: `«${c.course_title}» kursi sertifikati`, url: c.verify_url };
    if (navigator.share) {
      try {
        await navigator.share(data);
      } catch {}
    } else {
      await navigator.clipboard.writeText(c.verify_url);
      toast.success("Tekshiruv havolasi nusxalandi");
    }
  };

  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className="border-b-4 border-marker bg-board px-5 py-4 text-white">
        <p className="text-xs text-white/70">Seriya raqami</p>
        <p className="text-lg font-semibold tabular-nums tracking-wide">{c.serial_number}</p>
      </div>
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h3 className="font-semibold leading-snug">{c.course_title}</h3>
          {c.status === "revoked" && <Badge tone="brick">Bekor qilingan</Badge>}
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <div><dt className="text-muted">Sana</dt><dd className="font-medium">{formatDate(c.issued_at)}</dd></div>
          <div><dt className="text-muted">Hajm</dt><dd className="font-medium">{c.hours_count} soat</dd></div>
          <div><dt className="text-muted">Natija</dt><dd className="font-medium">{Math.round(c.final_score)}%</dd></div>
        </dl>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={download} loading={busy} size="sm"><Download /> {c.pdf_ready ? "PDF yuklab olish" : "PDF tayyorlash"}</Button>
          <Button onClick={share} variant="outline" size="sm"><Share2 /> Ulashish</Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await navigator.clipboard.writeText(c.verify_url);
              toast.success("Havola nusxalandi");
            }}
          >
            <Copy /> Havola
          </Button>
          <a href={c.verify_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-board hover:underline">
            Tekshiruv sahifasi <ExternalLink className="size-3.5" />
          </a>
        </div>
      </div>
    </article>
  );
}
