"use client";

import { FileSpreadsheet } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { BarList, DailyColumns } from "@/components/BarList";
import { Button, ErrorNote, PageLoader, PageTitle, Panel, Select } from "@/components/ui";
import { downloadFile } from "@/lib/api";
import { useData } from "@/lib/use-data";

interface Summary {
  total_users: number;
  enrollments: number;
  completed: number;
  completion_rate: number;
  avg_score: number | null;
  certificates: number;
  pending_assignments: number;
  signups: { date: string; count: number }[];
  certificates_series: { date: string; count: number }[];
  courses: { course_id: number; title: string; is_published: boolean; enrolled: number; completed: number; completion_rate: number; avg_score: number | null }[];
}

interface BreakdownRow { key: string; users: number; learners: number; enrolled: number; completed: number; completion_rate: number; avg_score: number | null }

const DIMENSIONS = { region: "Hudud", school: "Maktab", subject: "Fan" } as const;

export default function AnalyticsPage() {
  const { data, error, loading, reload } = useData<Summary>("/admin/analytics/summary");
  const [dim, setDim] = useState<keyof typeof DIMENSIONS>("region");
  const [course, setCourse] = useState("");
  const { data: rows } = useData<BreakdownRow[]>(`/admin/analytics/breakdown?group_by=${dim}${course ? `&course_id=${course}` : ""}`);
  const [exporting, setExporting] = useState<string | null>(null);

  const exportReport = async (fmt: "xlsx" | "csv") => {
    setExporting(fmt);
    try {
      await downloadFile(`/admin/analytics/export?fmt=${fmt}${course ? `&course_id=${course}` : ""}`, `hisobot.${fmt}`);
    } catch {
      toast.error("Hisobotni yuklab bo‘lmadi");
    } finally {
      setExporting(null);
    }
  };

  if (loading && !data) return <PageLoader />;
  if (error) return <ErrorNote message={error.message} onRetry={reload} />;
  if (!data) return null;

  return (
    <>
      <PageTitle
        title="Analitika"
        sub="Ro‘yxatdan o‘tish, kursni bitirish va test natijalari"
        actions={
          <>
            <Button variant="outline" onClick={() => exportReport("csv")} loading={exporting === "csv"}>CSV</Button>
            <Button onClick={() => exportReport("xlsx")} loading={exporting === "xlsx"}><FileSpreadsheet /> Excel hisobot</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <Tile label="Tinglovchilar" value={data.total_users} />
        <Tile label="Kursga yozilishlar" value={data.enrollments} />
        <Tile label="Bitirganlar" value={data.completed} />
        <Tile label="Bitirish ko‘rsatkichi" value={`${data.completion_rate}%`} />
        <Tile label="O‘rtacha test bali" value={data.avg_score !== null ? `${data.avg_score}%` : "—"} />
        <Tile label="Tekshirilmagan topshiriqlar" value={data.pending_assignments} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel className="p-5">
          <h2 className="font-semibold">Kunlik ro‘yxatdan o‘tishlar</h2>
          <p className="mb-4 text-sm text-muted">Oxirgi 90 kun, yangi tinglovchilar soni</p>
          <DailyColumns series={data.signups} caption="Kunlik ro‘yxatdan o‘tishlar" />
        </Panel>
        <Panel className="p-5">
          <h2 className="font-semibold">Berilgan sertifikatlar</h2>
          <p className="mb-4 text-sm text-muted">Jami {data.certificates} ta, kunlar kesimida</p>
          <DailyColumns series={data.certificates_series} caption="Kunlik berilgan sertifikatlar" />
        </Panel>
      </div>

      <Panel className="mt-6 p-5">
        <h2 className="font-semibold">Kurslar bo‘yicha bitirish ko‘rsatkichi</h2>
        <p className="mb-4 text-sm text-muted">Yozilganlarning necha foizi sertifikat olgan</p>
        <BarList
          caption="Kurslar bo‘yicha bitirish ko‘rsatkichi"
          max={100}
          format={(v) => `${v}%`}
          rows={data.courses.map((c) => ({
            key: c.title,
            value: c.completion_rate,
            detail: `${c.title}: ${c.completed} / ${c.enrolled} bitirgan, o‘rtacha ball ${c.avg_score ?? "—"}`,
          }))}
        />
      </Panel>

      <Panel className="mt-6 p-5">
        <div className="mb-4 flex flex-wrap items-end gap-3">
          <div className="mr-auto">
            <h2 className="font-semibold">{DIMENSIONS[dim]} kesimida</h2>
            <p className="text-sm text-muted">Yozilishlar, bitirish va o‘rtacha ball</p>
          </div>
          <Select value={dim} onChange={(e) => setDim(e.target.value as keyof typeof DIMENSIONS)} className="w-36" aria-label="Kesim">
            {Object.entries(DIMENSIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <Select value={course} onChange={(e) => setCourse(e.target.value)} className="w-56" aria-label="Kurs">
            <option value="">Barcha kurslar</option>
            {data.courses.map((c) => <option key={c.course_id} value={c.course_id}>{c.title}</option>)}
          </Select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-2 pr-3 font-medium">{DIMENSIONS[dim]}</th>
                <th className="py-2 pr-3 text-right font-medium">Foydalanuvchilar</th>
                <th className="py-2 pr-3 text-right font-medium">Yozilishlar</th>
                <th className="py-2 pr-3 text-right font-medium">Bitirganlar</th>
                <th className="w-48 py-2 pr-3 font-medium">Bitirish %</th>
                <th className="py-2 text-right font-medium">O‘rtacha ball</th>
              </tr>
            </thead>
            <tbody>
              {rows?.map((r) => (
                <tr key={r.key} className="border-b border-line/70 hover:bg-paper">
                  <td className="py-2 pr-3">{r.key}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.users}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.enrolled}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{r.completed}</td>
                  <td className="py-2 pr-3">
                    <span className="flex items-center gap-2">
                      <span className="h-2 flex-1 rounded-full bg-board-soft"><span className="block h-2 rounded-full bg-board" style={{ width: `${r.completion_rate}%` }} /></span>
                      <span className="w-12 text-right tabular-nums">{r.completion_rate}%</span>
                    </span>
                  </td>
                  <td className="py-2 text-right tabular-nums">{r.avg_score ?? "—"}</td>
                </tr>
              ))}
              {rows && rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-muted">Ma’lumot yo‘q</td></tr>}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function Tile({ label, value }: { label: string; value: number | string }) {
  return (
    <Panel className="p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </Panel>
  );
}
