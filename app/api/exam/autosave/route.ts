import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import {
  fetchSessionByToken,
  getMappings,
  insertAuditLog,
  mapSelectedOption,
  upsertResponses
} from "@/lib/exam-supabase";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as {
    responses?: Array<{
      displayNumber: number;
      selectedOption: string | null;
      markedForReview: boolean;
      timeSpent: number;
      firstVisitedAt?: string | null;
      answerChangeCount?: number;
    }>;
  };
  if (!payload.responses) {
    return NextResponse.json({ error: "Missing responses payload." }, { status: 400 });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }
    const mappingRows = await getMappings(session.id);
    const map = new Map(mappingRows.map((row) => [row.shuffled_position, row]));
    const mapped = payload.responses
      .map((response) => ({
        questionId: map.get(response.displayNumber)?.original_question_id,
        selectedOption: mapSelectedOption(response.selectedOption, map.get(response.displayNumber)?.option_order ?? null),
        markedForReview: response.markedForReview,
        timeSpent: response.timeSpent,
        firstVisitedAt: response.firstVisitedAt ?? null,
        answerChangeCount: response.answerChangeCount ?? 0
      }))
      .filter((response) => Boolean(response.questionId)) as Array<{
        questionId: number;
        selectedOption: string | null;
        markedForReview: boolean;
        timeSpent: number;
        firstVisitedAt: string | null;
        answerChangeCount: number;
      }>;

    await upsertResponses(session.id, mapped);
    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "autosave",
      actionDetails: { responseCount: mapped.length }
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("autosave error", error);
    const message = error instanceof Error ? error.message : "Unable to autosave.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
