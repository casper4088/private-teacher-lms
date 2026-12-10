import Link from "next/link";
import type { CourseCard } from "@/lib/types";
import { ProgressBar } from "./ProgressBar";
import { Badge } from "./ui";

export function CourseCardView({ c }: { c: CourseCard }) {
  return (
    <Link
      href={`/courses/${c.slug}`}
      className="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface hover:border-board"
    >
      {c.thumbnail_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- presigned storage URL, not optimizable
        <img src={c.thumbnail_url} alt="" className="aspect-[16/9] w-full object-cover" />
      ) : (
        <div className="flex aspect-[16/9] items-end bg-board p-4">
          <span className="line-clamp-2 text-lg font-semibold leading-snug text-white/95">{c.title}</span>
        </div>
      )}
      <div className="flex flex-1 flex-col p-4">
        <p className="font-semibold leading-snug group-hover:text-board">{c.title}</p>
        <p className="mt-1 line-clamp-2 text-sm text-muted">{c.description}</p>
        <div className="mt-auto pt-4">
          {c.progress_percent !== null && c.enrolled ? (
            <div className="flex items-center gap-3">
              <ProgressBar value={c.progress_percent} size="sm" label={`${c.title} progressi`} />
              <span className="text-sm font-semibold tabular-nums">{Math.round(c.progress_percent)}%</span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              <span>{c.lessons_count} ta dars</span>
              {c.hours_count > 0 && <span>{c.hours_count} akademik soat</span>}
              {c.enrolled && <Badge tone="board">Yozilgansiz</Badge>}
            </div>
          )}
        </div>
      </div>
    </Link>
  );
}
