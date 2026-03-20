import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { fetchSessionByToken, insertAuditLog } from "@/lib/exam-supabase";
import { supabaseAdmin } from "@/lib/supabaseClient";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as {
    difficultyRating?: number;
    uiRating?: number;
    calculatorRating?: number;
    overallRating?: number;
    wouldRecommend?: number;
    issues?: string;
    suggestions?: string;
    positiveFeedback?: string;
  };

  if (!payload.difficultyRating || !payload.uiRating || !payload.calculatorRating || !payload.overallRating || !payload.wouldRecommend) {
    return NextResponse.json({ error: "Missing feedback ratings." }, { status: 400 });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    const { error } = await supabaseAdmin.from("feedback").upsert({
      session_id: session.id,
      student_id: session.student_id,
      difficulty_rating: payload.difficultyRating,
      ui_experience_rating: payload.uiRating,
      calculator_rating: payload.calculatorRating,
      overall_experience: payload.overallRating,
      technical_issues: payload.issues ?? null,
      suggestions: payload.suggestions ?? null,
      positive_feedback: payload.positiveFeedback ?? null,
      would_recommend: payload.wouldRecommend ?? null,
      submitted_at: new Date().toISOString()
    }, { onConflict: "session_id" });
    if (error) {
      throw new Error(error.message);
    }

    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "feedback_submitted",
      actionDetails: { overallRating: payload.overallRating }
    });

    const response = NextResponse.json({ ok: true, submittedAt: new Date().toISOString() });
    response.cookies.set({ name: EXAM_SESSION_COOKIE, value: "", ...baseCookieOptions, maxAge: 0 });
    return response;
  } catch (error) {
    console.error("feedback error", error);
    const message = error instanceof Error ? error.message : "Unable to submit feedback.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
