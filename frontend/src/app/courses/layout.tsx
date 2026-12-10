import { AppShell } from "@/components/AppShell";

export default function CoursesLayout({ children }: { children: React.ReactNode }) {
  return <AppShell requireAuth={false}>{children}</AppShell>;
}
