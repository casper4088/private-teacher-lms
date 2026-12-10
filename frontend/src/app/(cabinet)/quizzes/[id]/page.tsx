import { QuizView } from "./QuizView";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <QuizView id={Number(id)} />;
}
