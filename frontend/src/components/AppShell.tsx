"use client";

import { Award, Bell, BookOpen, Home, LayoutDashboard, LogOut, User as UserIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";
import { LinkButton, PageLoader } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Bosh sahifa", icon: Home },
  { href: "/courses", label: "Kurslar", icon: BookOpen },
  { href: "/certificates", label: "Sertifikatlar", icon: Award },
  { href: "/notifications", label: "Xabarlar", icon: Bell },
  { href: "/profile", label: "Profil", icon: UserIcon },
];

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("flex items-center gap-2 font-semibold tracking-tight", className)}>
      <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="#1f4e4a" />
        <path d="M8 22V10l8 6 8-6v12" fill="none" stroke="#f5f7f6" strokeWidth="2.6" strokeLinejoin="round" />
        <rect x="7" y="24.5" width="18" height="2.5" rx="1.25" fill="#f2c94c" />
      </svg>
      <span className="text-[17px]">Malaka</span>
    </Link>
  );
}

function useUnread(enabled: boolean) {
  const [count, setCount] = useState(0);
  const pathname = usePathname();
  useEffect(() => {
    if (!enabled) return;
    api<Notification[]>("/me/notifications")
      .then((n) => setCount(n.filter((x) => !x.is_read).length))
      .catch(() => {});
  }, [enabled, pathname]);
  return count;
}

/** Cabinet frame: side rail on desktop, bottom tab bar on phones. `requireAuth` redirects guests to /login. */
export function AppShell({ children, requireAuth = true, wide = false }: { children: React.ReactNode; requireAuth?: boolean; wide?: boolean }) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const unread = useUnread(!!user);

  useEffect(() => {
    if (requireAuth && !loading && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [requireAuth, loading, user, router, pathname]);

  if (loading || (requireAuth && !user)) return <PageLoader />;

  if (!user) {
    return (
      <div className="min-h-dvh">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
            <Logo />
            <div className="flex gap-2">
              <LinkButton href="/login" variant="ghost">Kirish</LinkButton>
              <LinkButton href="/register">Ro‘yxatdan o‘tish</LinkButton>
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      </div>
    );
  }

  const isStaff = user.role === "admin" || user.role === "trainer";
  const active = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[240px_1fr]">
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface px-3 py-5 md:flex">
        <Logo className="px-3" />
        <nav className="mt-8 flex flex-col gap-0.5" aria-label="Asosiy menyu">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium text-muted hover:bg-board-soft hover:text-ink",
                active(href) && "bg-board-soft text-board",
              )}
            >
              <Icon className="size-[18px]" />
              {label}
              {href === "/notifications" && unread > 0 && (
                <span className="ml-auto rounded-full bg-marker px-1.5 text-xs font-semibold text-ink">{unread}</span>
              )}
            </Link>
          ))}
          {isStaff && (
            <Link
              href="/admin"
              className={cn(
                "mt-4 flex items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-[15px] font-medium hover:bg-board-soft",
                active("/admin") && "border-board bg-board text-white hover:bg-board-deep",
              )}
            >
              <LayoutDashboard className="size-[18px]" />
              Boshqaruv paneli
            </Link>
          )}
        </nav>
        <div className="mt-auto border-t border-line px-3 pt-4">
          <p className="truncate text-sm font-semibold">{user.full_name}</p>
          <p className="text-xs text-muted">{user.points} ball</p>
          <button onClick={logout} className="mt-3 flex items-center gap-2 text-sm text-muted hover:text-brick">
            <LogOut className="size-4" /> Chiqish
          </button>
        </div>
      </aside>

      <div className="min-w-0 pb-20 md:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur md:hidden">
          <Logo />
          {isStaff && (
            <LinkButton href="/admin" size="sm" variant="outline">
              <LayoutDashboard /> Panel
            </LinkButton>
          )}
        </header>
        <main className={cn("mx-auto px-4 py-6 md:px-8 md:py-10", wide ? "max-w-7xl" : "max-w-5xl")}>{children}</main>
      </div>

      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Asosiy menyu"
      >
        {NAV.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[11px] text-muted", active(href) && "text-board")}
          >
            <Icon className="size-5" />
            {label}
            {href === "/notifications" && unread > 0 && (
              <span className="absolute right-[22%] top-1 size-2 rounded-full bg-marker ring-2 ring-surface" />
            )}
          </Link>
        ))}
      </nav>
    </div>
  );
}
