import { SiteShell } from "@/components/site-shell";
import { AdminDashboard } from "@/components/admin-dashboard";
import { getSubjects, getTests } from "@/lib/db";

export const dynamic = "force-dynamic";
 
export default async function AdminPage() {
  const [subjects, tests] = await Promise.all([getSubjects(), getTests()]);

  return (
    <SiteShell
      eyebrow="Administrator Workspace"
      title="Trinetra Admin Portal"
      description="Upload and manage GATE-style tests, answer keys, hints, and future test series."
      adminLinkMode="visible"
    >
      <AdminDashboard subjects={subjects} initialTests={tests} />
    </SiteShell>
  );
}

