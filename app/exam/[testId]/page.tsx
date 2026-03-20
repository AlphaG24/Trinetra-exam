import { PilotExam } from "@/components/pilot-exam";

export const dynamic = "force-dynamic";

export default async function ExamPage({ params }: { params: Promise<{ testId: string }> }) {
  const { testId } = await params;
  return (
    <div className="shell exam-shell-wrapper">
      <PilotExam testId={testId} />
    </div>
  );
}
