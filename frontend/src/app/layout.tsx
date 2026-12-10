import type { Metadata, Viewport } from "next";
import { Onest } from "next/font/google";
import { Toaster } from "sonner";
import { AuthProvider } from "@/lib/auth";
import "./globals.css";

const onest = Onest({ subsets: ["latin", "latin-ext", "cyrillic"], variable: "--font-onest", display: "swap" });

export const metadata: Metadata = {
  title: { default: "Malaka — o‘qituvchilar uchun LMS", template: "%s · Malaka" },
  description: "O‘qituvchilar malakasini oshirish platformasi: videodarslar, testlar va QR kodli elektron sertifikatlar.",
  applicationName: "Malaka LMS",
};

export const viewport: Viewport = {
  themeColor: "#1f4e4a",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz" className={onest.variable}>
      <body className="min-h-dvh antialiased">
        <AuthProvider>{children}</AuthProvider>
        <Toaster position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
