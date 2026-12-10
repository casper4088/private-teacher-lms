import { cn } from "@/lib/utils";

/** Marker-yellow fill on a quiet track; a threshold tick shows the required watch percentage. */
export function ProgressBar({
  value, threshold, className, label, size = "md",
}: { value: number; threshold?: number; className?: string; label?: string; size?: "sm" | "md" }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("w-full", className)}>
      <div
        role="progressbar"
        aria-valuenow={Math.round(v)}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
        className={cn("relative w-full overflow-hidden rounded-full bg-board-soft", size === "sm" ? "h-1.5" : "h-2.5")}
      >
        <div
          className={cn("h-full rounded-full transition-[width] duration-500", v >= (threshold ?? 100) ? "bg-board" : "bg-marker")}
          style={{ width: `${v}%` }}
        />
        {threshold !== undefined && (
          <div className="absolute top-0 h-full w-0.5 bg-board/60" style={{ left: `${threshold}%` }} title={`Talab: ${threshold}%`} />
        )}
      </div>
    </div>
  );
}
