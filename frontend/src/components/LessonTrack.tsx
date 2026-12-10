import { Check, ClipboardCheck, FileUp, Lock, Play } from "lucide-react";
import Link from "next/link";
import type { ModuleOut, QuizBrief } from "@/lib/types";
import { cn, formatDuration } from "@/lib/utils";

/**
 * The course "notebook margin": a vertical track where each lesson is a stop.
 * Completed stops fill with board-green, the current one is marked in yellow, locked ones stay grey.
 */
export function LessonTrack({
  modules, finals, currentLessonId, enrolled,
}: { modules: ModuleOut[]; finals: QuizBrief[]; currentLessonId?: number | null; enrolled: boolean }) {
  return (
    <div className="space-y-6">
      {modules.map((m, mi) => (
        <section key={m.id}>
          <h3 className="mb-2 flex items-baseline gap-2 text-[15px] font-semibold">
            <span className="text-muted">{mi + 1}-modul.</span> {m.title}
          </h3>
          <ol className="track space-y-1">
            {m.lessons.map((l) => {
              const isCurrent = l.id === currentLessonId;
              const clickable = enrolled && !l.locked;
              const body = (
                <>
                  <span
                    className={cn(
                      "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2 bg-surface",
                      l.completed && "border-board bg-board text-white",
                      !l.completed && isCurrent && "border-marker bg-marker text-ink",
                      !l.completed && !isCurrent && (l.locked ? "border-line text-muted" : "border-board/40 text-board"),
                    )}
                  >
                    {l.completed ? <Check className="size-4" /> : l.locked ? <Lock className="size-3.5" /> : <Play className="size-3.5" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[15px]", l.locked && "text-muted", isCurrent && "font-semibold")}>{l.title}</span>
                    <span className="flex items-center gap-2 text-xs text-muted">
                      {formatDuration(l.duration_sec)}
                      {!l.completed && l.watch_percent > 0 && <span>{Math.round(l.watch_percent)}% ko‘rilgan</span>}
                      {l.has_assignment && <span className="inline-flex items-center gap-1"><FileUp className="size-3" /> topshiriq</span>}
                    </span>
                  </span>
                </>
              );
              return (
                <li key={l.id}>
                  {clickable ? (
                    <Link href={`/lessons/${l.id}`} className={cn("flex items-center gap-3 rounded-lg py-1.5 pr-2 hover:bg-board-soft", isCurrent && "bg-marker-soft")}>
                      {body}
                    </Link>
                  ) : (
                    <div className="flex items-center gap-3 py-1.5 pr-2" title={l.locked ? "Oldingi darsni yakunlang" : undefined}>{body}</div>
                  )}
                </li>
              );
            })}
            {m.quizzes.map((q) => <QuizStop key={q.id} q={q} enrolled={enrolled} />)}
          </ol>
        </section>
      ))}
      {finals.length > 0 && (
        <section>
          <h3 className="mb-2 text-[15px] font-semibold">Yakuniy imtihon</h3>
          <ol className="track space-y-1">{finals.map((q) => <QuizStop key={q.id} q={q} enrolled={enrolled} />)}</ol>
        </section>
      )}
    </div>
  );
}

function QuizStop({ q, enrolled }: { q: QuizBrief; enrolled: boolean }) {
  const clickable = enrolled && !q.locked;
  const body = (
    <>
      <span
        className={cn(
          "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-md border-2 bg-surface",
          q.passed ? "border-board bg-board text-white" : q.locked ? "border-line text-muted" : "border-board/40 text-board",
        )}
      >
        {q.passed ? <Check className="size-4" /> : q.locked ? <Lock className="size-3.5" /> : <ClipboardCheck className="size-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block truncate text-[15px] font-medium", q.locked && "text-muted")}>{q.title}</span>
        <span className="text-xs text-muted">
          {q.questions_count} savol, o‘tish bali {q.pass_score}%
          {q.best_score !== null && `, eng yaxshi natija ${Math.round(q.best_score)}%`}
        </span>
      </span>
    </>
  );
  return (
    <li>
      {clickable ? (
        <Link href={`/quizzes/${q.id}`} className="flex items-center gap-3 rounded-lg py-1.5 pr-2 hover:bg-board-soft">{body}</Link>
      ) : (
        <div className="flex items-center gap-3 py-1.5 pr-2">{body}</div>
      )}
    </li>
  );
}
