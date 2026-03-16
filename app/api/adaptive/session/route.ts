import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import type { AttemptAnswer } from "@/lib/types";
import { answerAdaptiveQuestion, startAdaptiveSession } from "@/lib/adaptive-quiz";

type StartBody = {
  action: "start";
  constraints?: import("@/lib/adaptive-quiz").AdaptiveConstraints;
};

type AnswerBody = {
  action: "answer";
  sessionId: string;
  questionId: string;
  response?: AttemptAnswer;
  timeSpentSeconds?: number;
};

export async function POST(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as Partial<StartBody> | Partial<AnswerBody> | { action?: unknown };
  try {
    if (body.action === "start") {
      const payload = await startAdaptiveSession(user.id, (body as Partial<StartBody>).constraints);
      return NextResponse.json(payload, { status: 201 });
    }
    if (body.action === "answer") {
      const { sessionId, questionId } = body as Partial<AnswerBody>;
      if (!sessionId || !questionId) {
        return NextResponse.json({ error: "Missing sessionId or questionId." }, { status: 400 });
      }
      const payload = await answerAdaptiveQuestion(
        sessionId,
        questionId,
        (body as Partial<AnswerBody>).response,
        Number((body as Partial<AnswerBody>).timeSpentSeconds ?? 0)
      );
      return NextResponse.json(payload);
    }
    return NextResponse.json({ error: "Unknown adaptive action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to process adaptive session request.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
