import { SiteShell } from "@/components/site-shell";
import { AdminDashboard } from "@/components/admin-dashboard";
import { getSessionUser, getSubjects, getTests } from "@/lib/db";
import { ADMIN_SESSION_COOKIE, USER_SESSION_COOKIE } from "@/lib/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const store = await cookies();
  const adminToken = store.get(ADMIN_SESSION_COOKIE)?.value;
  const userToken = store.get(USER_SESSION_COOKIE)?.value;

  const [adminUser, normalUser] = await Promise.all([
    getSessionUser(adminToken, "admin"),
    getSessionUser(userToken, ["student", "contributor"])
  ]);

  if (!adminUser) {
    if (normalUser) {
      redirect("/student");
    }
    redirect("/login?next=%2Fadmin");
  }

  const [subjects, tests] = await Promise.all([getSubjects(), getTests()]);

  return (
    <SiteShell
      eyebrow="Administrator Workspace"
      title="Trinetra Admin Portal"
      description="Upload and manage GATE-style tests, answer keys, hints, and future test series."
    >
      <AdminDashboard subjects={subjects} initialTests={tests} />
    </SiteShell>
  );
}

