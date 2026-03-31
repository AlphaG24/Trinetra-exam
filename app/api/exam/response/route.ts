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
    displayNumber?: number;
    selectedOption?: string | null;
    markedForReview?: boolean;
    timeSpent?: number;
    firstVisitedAt?: string | null;
    answerChangeCount?: number;
  };

  if (!payload.displayNumber) {
    return NextResponse.json({ error: "Missing display number." }, { status: 400 });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }

    const mappingRows = await getMappings(session.id);
    const map = new Map(mappingRows.map((row) => [row.shuffled_position, row]));
    const mapping = map.get(payload.displayNumber);
    const questionId = mapping?.original_question_id;
    if (!questionId) {
      return NextResponse.json({ error: "Question mapping not found." }, { status: 400 });
    }

    await upsertResponses(session.id, [
      {
        questionId,
        selectedOption: mapSelectedOption(payload.selectedOption ?? null, mapping?.option_order ?? null),
        markedForReview: payload.markedForReview ?? false,
        timeSpent: payload.timeSpent ?? 0,
        firstVisitedAt: payload.firstVisitedAt ?? null,
        answerChangeCount: payload.answerChangeCount ?? 0
      }
    ]);

    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "response_saved",
      actionDetails: { displayNumber: payload.displayNumber }
    });

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("save response error", error);
    const message = error instanceof Error ? error.message : "Unable to save response.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
