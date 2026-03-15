import { SiteShell } from "@/components/site-shell";
import { UnifiedLogin } from "@/components/unified-login";
import { ADMIN_SESSION_COOKIE, USER_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type LoginPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const store = await cookies();
  const adminToken = store.get(ADMIN_SESSION_COOKIE)?.value;
  const userToken = store.get(USER_SESSION_COOKIE)?.value;

  const [adminUser, normalUser] = await Promise.all([
    getSessionUser(adminToken, "admin"),
    getSessionUser(userToken, ["student", "contributor"])
  ]);

  if (adminUser) {
    redirect("/admin");
  }
  if (normalUser) {
    redirect("/student");
  }

  const resolvedSearchParams = searchParams ? await searchParams : undefined;
  const next = firstValue(resolvedSearchParams?.next);

  return (
    <SiteShell
      eyebrow="Sign In"
      title="Login To Trinetra"
      description="Use your email and password to access your tests. Students can also continue with Google when enabled."
    >
      <UnifiedLogin nextPath={typeof next === "string" ? next : undefined} />
    </SiteShell>
  );
}
