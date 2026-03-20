import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import { fetchSessionByToken, insertAuditLog, insertViolation } from "@/lib/exam-supabase";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as {
    type?: string;
    actionTaken?: string;
    questionNumber?: number;
    metadata?: Record<string, unknown>;
  };

  if (!payload.type) {
    return NextResponse.json({ error: "Missing violation type." }, { status: 400 });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    await insertViolation({
      sessionId: session.id,
      violationType: payload.type,
      violationCount: session.violation_count,
      actionTaken: payload.actionTaken ?? "exam_continued",
      questionNumber: payload.questionNumber ?? null,
      metadata: payload.metadata ?? undefined
    });

    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "violation_log",
      actionDetails: { type: payload.type, action: payload.actionTaken ?? "exam_continued" }
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("violation log error", error);
    const message = error instanceof Error ? error.message : "Unable to log violation.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
