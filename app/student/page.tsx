import { SiteShell } from "@/components/site-shell";
import { StudentPortal } from "@/components/student-portal";
import { getSubjects } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function StudentPage() {
  const subjects = await getSubjects();

  return (
    <SiteShell
      eyebrow="Student Workspace"
      title="Trinetra Student Portal"
      description="Pick a subject, search available tests, attempt them any number of times, and review analytics."
      adminLinkMode="hidden"
    >
      <StudentPortal subjects={subjects} />
    </SiteShell>
  );
}

