import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { clearLiveExamSession, getSessionUser, trackLiveExamSession } from "@/lib/db";
import type { TrackLiveExamSessionPayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as TrackLiveExamSessionPayload;
  if (!payload.testId || !payload.startedAt) {
    return NextResponse.json({ error: "Missing exam session payload fields." }, { status: 400 });
  }

  try {
    await trackLiveExamSession(user.id, payload);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to track live exam session.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const testId = request.nextUrl.searchParams.get("testId");
  if (!testId) {
    return NextResponse.json({ error: "testId is required." }, { status: 400 });
  }

  await clearLiveExamSession(user.id, testId);
  return NextResponse.json({ ok: true });
}
