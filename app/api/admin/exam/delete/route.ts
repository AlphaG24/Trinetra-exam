import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as { examIds?: string[] };
  const examIds = payload.examIds?.filter(Boolean) ?? [];
  if (!examIds.length) {
    return NextResponse.json({ error: "No exams selected." }, { status: 400 });
  }

  try {
    const chunk = <T,>(items: T[], size = 100) => {
      const batches: T[][] = [];
      for (let i = 0; i < items.length; i += size) {
        batches.push(items.slice(i, i + size));
      }
      return batches;
    };
    const { data: sessions, error: sessionError } = await supabaseAdmin
      .from("exam_sessions")
      .select("id")
      .in("exam_id", examIds);
    if (sessionError) {
      throw new Error(sessionError.message);
    }
    const sessionIds = sessions?.map((session) => session.id) ?? [];

    if (sessionIds.length) {
      const sessionChunks = chunk(sessionIds, 50);
      for (const batch of sessionChunks) {
        const { error: responsesError } = await supabaseAdmin.from("student_responses").delete().in("session_id", batch);
        if (responsesError) throw new Error(responsesError.message);
        const { error: mappingError } = await supabaseAdmin.from("student_question_mapping").delete().in("session_id", batch);
        if (mappingError) throw new Error(mappingError.message);
        const { error: violationError } = await supabaseAdmin.from("violation_logs").delete().in("session_id", batch);
        if (violationError) throw new Error(violationError.message);
        const { error: auditError } = await supabaseAdmin.from("audit_log").delete().in("session_id", batch);
        if (auditError) throw new Error(auditError.message);
        const { error: feedbackError } = await supabaseAdmin.from("feedback").delete().in("session_id", batch);
        if (feedbackError) throw new Error(feedbackError.message);
        const { error: resultsError } = await supabaseAdmin.from("exam_results").delete().in("session_id", batch);
        if (resultsError) throw new Error(resultsError.message);
      }
    }

    const { error: sessionsDeleteError } = await supabaseAdmin.from("exam_sessions").delete().in("exam_id", examIds);
    if (sessionsDeleteError) {
      throw new Error(sessionsDeleteError.message);
    }

    const { error: questionsError } = await supabaseAdmin.from("questions").delete().in("exam_id", examIds);
    if (questionsError) {
      throw new Error(questionsError.message);
    }

    const { error } = await supabaseAdmin.from("exams").delete().in("id", examIds);
    if (error) {
      throw new Error(error.message);
    }
    return NextResponse.json({ ok: true, deleted: examIds.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete live exams.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
