import { Logo } from "@/components/AppShell";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-paper px-4 py-10">
      <Logo className="mb-8" />
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 md:p-8">{children}</div>
    </div>
  );
}
