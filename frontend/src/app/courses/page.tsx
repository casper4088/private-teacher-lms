"use client";

import { Search } from "lucide-react";
import { useEffect, useState } from "react";
import { CourseCardView } from "@/components/CourseCardView";
import { Empty, ErrorNote, Input, PageLoader, PageTitle } from "@/components/ui";
import type { CourseCard } from "@/lib/types";
import { useData } from "@/lib/use-data";

export default function CatalogPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading, reload } = useData<CourseCard[]>(`/courses${query ? `?q=${encodeURIComponent(query)}` : ""}`);

  return (
    <>
      <PageTitle title="Kurslar katalogi" sub="Ochiq kurslar va sizga biriktirilgan kurslar" />
      <div className="relative mb-6 max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kurs nomi bo‘yicha qidirish" className="pl-9" aria-label="Qidirish" />
      </div>
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? (
        <PageLoader />
      ) : data && data.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((c) => <CourseCardView key={c.id} c={c} />)}
        </div>
      ) : (
        <Empty title={query ? "Hech narsa topilmadi" : "Hozircha nashr etilgan kurs yo‘q"}>
          {query ? "Boshqa so‘z bilan qidirib ko‘ring." : "Kurslar nashr etilgach shu yerda paydo bo‘ladi."}
        </Empty>
      )}
    </>
  );
}
