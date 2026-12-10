"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Empty, ErrorNote, PageLoader, PageTitle, Panel } from "@/components/ui";
import { api } from "@/lib/api";
import type { Notification } from "@/lib/types";
import { useData } from "@/lib/use-data";
import { cn, formatDateTime } from "@/lib/utils";

export default function NotificationsPage() {
  const { data, error, loading, reload } = useData<Notification[]>("/me/notifications");
  useEffect(() => {
    if (data?.some((n) => !n.is_read)) api("/me/notifications/read-all", { method: "POST" }).catch(() => {});
  }, [data]);

  return (
    <>
      <PageTitle title="Xabarlar" sub="Yangi darslar, test natijalari va sertifikatlar haqida. Telegram'ni ulasangiz, xabarlar botga ham keladi." />
      {error && <ErrorNote message={error.message} onRetry={reload} />}
      {loading && !data ? <PageLoader /> : data?.length ? (
        <Panel className="divide-y divide-line">
          {data.map((n) => {
            const body = (
              <div className="flex gap-3 px-4 py-3.5">
                <span className={cn("mt-2 size-2 shrink-0 rounded-full", n.is_read ? "bg-transparent" : "bg-marker")} />
                <div className="min-w-0">
                  <p className="font-medium">{n.title}</p>
                  {n.body && <p className="mt-0.5 whitespace-pre-line text-sm text-muted">{n.body}</p>}
                  <p className="mt-1 text-xs text-muted">{formatDateTime(n.created_at)}</p>
                </div>
              </div>
            );
            return n.link ? <Link key={n.id} href={n.link} className="block hover:bg-paper">{body}</Link> : <div key={n.id}>{body}</div>;
          })}
        </Panel>
      ) : (
        <Empty title="Xabarlar yo‘q">Yangi dars qo‘shilganda yoki topshiriqingiz baholanganda shu yerda ko‘rasiz.</Empty>
      )}
    </>
  );
}
