import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { grantSessionReentry } from "@/lib/exam-supabase";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json().catch(() => null)) as {
    sessionId?: string;
    mode?: "reset" | "resume";
    reason?: string;
    timeOverrideMinutes?: number | null;
  } | null;

  if (!payload?.sessionId || !payload?.mode) {
    return NextResponse.json({ error: "Missing sessionId or mode." }, { status: 400 });
  }

  try {
    await grantSessionReentry({
      sessionId: payload.sessionId,
      mode: payload.mode,
      reason: payload.reason,
      grantedBy: typeof user === "string" ? user : user.email ?? user.id ?? "admin",
      timeOverrideMinutes: payload.timeOverrideMinutes ?? null
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to grant re-entry.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
