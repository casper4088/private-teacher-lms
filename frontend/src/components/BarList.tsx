import { cn } from "@/lib/utils";

/**
 * Single-series horizontal bars (one hue, no legend needed). The value is printed in text ink at the
 * end of each bar; hovering a row shows the full breakdown.
 */
export function BarList({
  rows, max, format = (v) => String(v), caption,
}: {
  rows: { key: string; value: number; detail?: string }[];
  max?: number;
  format?: (v: number) => string;
  caption: string;
}) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="text-sm text-muted">Ma’lumot yo‘q</p>;
  return (
    <figure>
      <ul className="space-y-2" aria-label={caption}>
        {rows.map((r) => (
          <li key={r.key} className="group grid grid-cols-[minmax(90px,38%)_1fr] items-center gap-3 text-sm" title={r.detail ?? `${r.key}: ${format(r.value)}`}>
            <span className="truncate text-muted group-hover:text-ink">{r.key}</span>
            <span className="flex items-center gap-2">
              <span className="h-3 flex-1 rounded-r bg-transparent">
                <span
                  className={cn("block h-3 rounded-r-[4px] bg-board group-hover:bg-board-deep", r.value === 0 && "bg-line")}
                  style={{ width: `${Math.max(r.value > 0 ? 1.5 : 0.5, (r.value / top) * 100)}%` }}
                />
              </span>
              <span className="w-14 text-right font-medium tabular-nums">{format(r.value)}</span>
            </span>
          </li>
        ))}
      </ul>
      <figcaption className="sr-only">{caption}</figcaption>
    </figure>
  );
}

/** Daily counts as thin columns on a shared baseline. */
export function DailyColumns({ series, caption }: { series: { date: string; count: number }[]; caption: string }) {
  if (!series.length) return <p className="text-sm text-muted">Ma’lumot yo‘q</p>;
  const top = Math.max(1, ...series.map((s) => s.count));
  return (
    <figure>
      <div className="flex h-28 items-end gap-[2px] border-b border-line" role="img" aria-label={caption}>
        {series.map((s) => (
          <div key={s.date} className="group relative flex h-full max-w-6 flex-1 items-end">
            <div className="w-full rounded-t-[3px] bg-board group-hover:bg-marker" style={{ height: `${(s.count / top) * 100}%`, minHeight: 2 }} />
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-xs text-white group-hover:block">
              {s.date}: {s.count}
            </span>
          </div>
        ))}
      </div>
      <figcaption className="mt-1 flex justify-between text-xs text-muted">
        <span>{series[0].date}</span>
        <span>{series[series.length - 1].date}</span>
      </figcaption>
    </figure>
  );
}
