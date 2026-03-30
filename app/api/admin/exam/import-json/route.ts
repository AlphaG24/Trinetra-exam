import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { upsertExamWithQuestions } from "@/lib/exam-supabase";
import type { Question } from "@/lib/types";

type ImportExamBody = {
  examId?: string;
  title: string;
  subject: string;
  durationMinutes: number;
  scheduledStart?: string;
  notes?: string;
  questions: Question[];
  feedbackEnabled?: boolean;
  feedbackMandatory?: boolean;
  feedbackTemplate?: Record<string, unknown> | null;
  unsavedAnswerWarning?: boolean;
};

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

function normalizeExamPayload(value: ImportExamBody) {
  if (!value.title || !value.subject || !value.durationMinutes) {
    throw new Error("Title, subject, and duration are required.");
  }
  if (!value.questions?.length) {
    throw new Error("Please include at least one question in the JSON file.");
  }
  return {
    examId: value.examId,
    title: value.title,
    subject: value.subject,
    durationMinutes: value.durationMinutes,
    scheduledStart: value.scheduledStart,
    notes: value.notes,
    questions: value.questions,
    feedbackEnabled: value.feedbackEnabled,
    feedbackMandatory: value.feedbackMandatory,
    feedbackTemplate: value.feedbackTemplate ?? null,
    unsavedAnswerWarning: value.unsavedAnswerWarning
  };
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const payload = (await request.json()) as { exams?: ImportExamBody[] } & ImportExamBody;
    const exams = Array.isArray(payload.exams) ? payload.exams : [payload];
    const results = [];

    for (const exam of exams) {
      const normalized = normalizeExamPayload(exam);
      const created = await upsertExamWithQuestions(normalized);
      results.push(created);
    }

    return NextResponse.json({ exams: results });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to import exam.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
