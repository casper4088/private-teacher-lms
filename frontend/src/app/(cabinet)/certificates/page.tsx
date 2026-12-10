"use client";

import { CertificateCard } from "@/components/CertificateCard";
import { Empty, ErrorNote, LinkButton, PageLoader, PageTitle } from "@/components/ui";
import type { Certificate } from "@/lib/types";
import { useData } from "@/lib/use-data";

export default function CertificatesPage() {
  const { data, error, loading, reload } = useData<Certificate[]>("/certificates/my");
  return (
    <>
      <PageTitle title="Mening sertifikatlarim" sub="Har bir sertifikatni QR kod yoki havola orqali istalgan kishi tekshira oladi." />
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? (
        <PageLoader />
      ) : data?.length ? (
        <div className="grid gap-4 md:grid-cols-2">{data.map((c) => <CertificateCard key={c.id} c={c} />)}</div>
      ) : (
        <Empty title="Hali sertifikat yo‘q" action={<LinkButton href="/dashboard">Kurslarni davom ettirish</LinkButton>}>
          Kursdagi barcha darslarni ko‘rib, yakuniy imtihondan o‘tganingizda sertifikat shu yerda paydo bo‘ladi.
        </Empty>
      )}
    </>
  );
}
