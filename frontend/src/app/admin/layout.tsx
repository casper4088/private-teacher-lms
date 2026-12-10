"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/admin", label: "Analitika", admin: false },
  { href: "/admin/courses", label: "Kurslar", admin: false },
  { href: "/admin/assignments", label: "Topshiriqlar", admin: false },
  { href: "/admin/users", label: "Foydalanuvchilar", admin: true },
  { href: "/admin/groups", label: "Guruhlar", admin: true },
  { href: "/admin/certificates", label: "Sertifikatlar", admin: true },
];

function AdminFrame({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const pathname = usePathname();
  if (!user) return null;
  if (user.role === "learner")
    return <p className="text-muted">Bu bo‘lim faqat trenerlar va administratorlar uchun.</p>;
  const tabs = TABS.filter((t) => !t.admin || user.role === "admin");
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));
  return (
    <>
      <nav className="-mx-4 mb-6 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0" aria-label="Boshqaruv bo‘limlari">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium",
              active(t.href) ? "border-board text-board" : "border-transparent text-muted hover:text-ink",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell wide>
      <AdminFrame>{children}</AdminFrame>
    </AppShell>
  );
}
