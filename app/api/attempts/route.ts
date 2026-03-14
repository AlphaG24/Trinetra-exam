import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser, getStudentAttempts, submitAttempt } from "@/lib/db";
import type { SubmitAttemptPayload } from "@/lib/types";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const subject = request.nextUrl.searchParams.get("subject") ?? undefined;
  const attempts = await getStudentAttempts(user.id, subject);
  return NextResponse.json({ attempts });
}

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as SubmitAttemptPayload;
  if (!payload.testId || !payload.startedAt) {
    return NextResponse.json({ error: "Missing attempt payload fields" }, { status: 400 });
  }

  try {
    const attempt = await submitAttempt({
      ...payload,
      studentName: user.name,
      userId: user.id,
      year: user.year ?? "Passout"
    });
    return NextResponse.json({ attempt }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to submit attempt";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
