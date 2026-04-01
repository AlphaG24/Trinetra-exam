import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser, getTests } from "@/lib/db";
import { upsertExamWithQuestions } from "@/lib/exam-supabase";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const payload = (await request.json().catch(() => null)) as {
      testIds?: string[];
      feedbackEnabled?: boolean;
      feedbackMandatory?: boolean;
      feedbackTemplate?: Record<string, unknown> | null;
      unsavedAnswerWarning?: boolean;
    } | null;
    const requestedIds = payload?.testIds?.filter(Boolean) ?? null;
    const tests = await getTests();
    const filteredTests = requestedIds?.length
      ? tests.filter((test) => requestedIds.includes(test.id))
      : tests;
    const results = [];

    for (const test of filteredTests) {
      if (!test.questions?.length) {
        continue;
      }
      const created = await upsertExamWithQuestions({
        examId: test.id,
        title: test.title,
        subject: test.subject,
        durationMinutes: test.durationMinutes,
        notes: test.notes,
        feedbackEnabled: payload?.feedbackEnabled,
        feedbackMandatory: payload?.feedbackMandatory,
        feedbackTemplate: payload?.feedbackTemplate ?? null,
        unsavedAnswerWarning: payload?.unsavedAnswerWarning,
        questions: test.questions.map((question) => ({
          type: question.type,
          prompt: question.prompt,
          topic: question.topic,
          section: question.section,
          marks: question.marks,
          options: question.options,
          answer: question.answer,
          imageUrl: question.imageUrl
        }))
      });
      results.push(created);
    }

    return NextResponse.json({ exams: results, total: results.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to sync tests.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
