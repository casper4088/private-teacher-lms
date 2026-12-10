import type { Metadata } from "next";
import { VerifyView } from "./VerifyView";

export const metadata: Metadata = { title: "Sertifikatni tekshirish", robots: { index: false } };

export default async function Page({ params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  return <VerifyView uuid={uuid} />;
}
