import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import { fetchSessionByToken, insertAuditLog, insertViolation, updateSessionMaxViolations, updateViolationCount } from "@/lib/exam-supabase";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as {
    type?: "blur" | "visibility" | "fullscreen" | "copy" | "paste" | "contextmenu" | "devtools" | "printscreen" | "other";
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
    const maxViolations = 3;
    const newCount = session.violation_count + 1;
    await updateViolationCount(session.id, newCount);
    if (session.max_violations !== maxViolations) {
      await updateSessionMaxViolations(session.id, maxViolations);
    }
    await insertViolation({
      sessionId: session.id,
      violationType: mapViolationType(payload.type),
      violationCount: newCount,
      actionTaken: newCount >= maxViolations ? "auto_submit" : "warning_5sec",
      questionNumber: payload.questionNumber ?? null,
      metadata: { source: payload.type, ...payload.metadata }
    });
    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "violation_logged",
      actionDetails: { type: payload.type, count: newCount }
    });
    return NextResponse.json({
      violationCount: newCount,
      shouldSubmit: newCount >= maxViolations,
      maxViolations
    });
  } catch (error) {
    console.error("violation error", error);
    const message = error instanceof Error ? error.message : "Unable to record violation.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function mapViolationType(type: "blur" | "visibility" | "fullscreen" | "copy" | "paste" | "contextmenu" | "devtools" | "printscreen" | "other") {
  switch (type) {
    case "visibility":
      return "tab_switch";
    case "blur":
      return "window_minimize";
    case "fullscreen":
      return "fullscreen_exit";
    case "copy":
      return "copy_attempt";
    case "paste":
      return "paste_attempt";
    case "contextmenu":
      return "screenshot_attempt";
    case "printscreen":
      return "screenshot_attempt";
    case "devtools":
      return "browser_blur";
    default:
      return "browser_blur";
  }
}
