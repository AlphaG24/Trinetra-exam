import { SiteShell } from "@/components/site-shell";
import { StudentPortal } from "@/components/student-portal";
import { getSessionUser, getSubjects } from "@/lib/db";
import { ADMIN_SESSION_COOKIE, USER_SESSION_COOKIE } from "@/lib/auth";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type StudentPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function buildNextFromSearchParams(searchParams: Record<string, string | string[] | undefined> | undefined) {
  const params = new URLSearchParams();
  for (const [key, raw] of Object.entries(searchParams ?? {})) {
    if (raw === undefined) continue;
    if (Array.isArray(raw)) {
      for (const item of raw) params.append(key, item);
    } else {
      params.set(key, raw);
    }
  }
  const suffix = params.toString();
  return suffix ? `/student?${suffix}` : "/student";
}

export default async function StudentPage({ searchParams }: StudentPageProps) {
  const store = await cookies();
  const userToken = store.get(USER_SESSION_COOKIE)?.value;
  const adminToken = store.get(ADMIN_SESSION_COOKIE)?.value;

  const [user, adminUser] = await Promise.all([
    getSessionUser(userToken, ["student", "contributor"]),
    getSessionUser(adminToken, "admin")
  ]);

  if (!user) {
    if (adminUser) {
      redirect("/admin");
    }
    const resolvedSearchParams = searchParams ? await searchParams : undefined;
    const nextPath = buildNextFromSearchParams(resolvedSearchParams);
    redirect(`/login?next=${encodeURIComponent(nextPath)}`);
  }

  const subjects = await getSubjects();

  return (
    <SiteShell
      eyebrow="Student Workspace"
      title="Trinetra Student Portal"
      description="Pick a subject, search available tests, attempt them any number of times, and review analytics."
    >
      <StudentPortal subjects={subjects} />
    </SiteShell>
  );
}

