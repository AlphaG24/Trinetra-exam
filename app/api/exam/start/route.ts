import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import {
  buildSignature,
  buildOptionOrder,
  applyOptionOrder,
  fetchExam,
  fetchQuestions,
  fetchSessionByToken,
  getMappings,
  insertAuditLog,
  shuffleQuestionsBySection,
  storeShuffleMapping,
  updateSessionStart
} from "@/lib/exam-supabase";
import { supabaseAdmin } from "@/lib/supabaseClient";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }
    if (session.status !== "active") {
      return NextResponse.json({ error: "Session already closed." }, { status: 400 });
    }

    const exam = await fetchExam(session.exam_id);
    const questions = await fetchQuestions(exam.id);

    if (!questions.length) {
      return NextResponse.json({ error: "No questions available for this exam." }, { status: 400 });
    }

    const existing = await getMappings(session.id);
    let orderedQuestions: typeof questions;
    if (existing.length) {
      const questionMap = new Map(questions.map((question) => [question.id, question]));
      orderedQuestions = existing
        .map((row) => {
          const question = questionMap.get(row.original_question_id);
          if (!question) return null;
          return applyOptionOrder(question, row.option_order ?? null);
        })
        .filter(Boolean) as typeof questions;
    } else {
      let shuffled = shuffleQuestionsBySection(questions);
      let signature = buildSignature(shuffled.map((q) => q.id));
      let attempts = 0;
      while (attempts < 4) {
        const { data } = await supabaseAdmin
          .from("audit_log")
          .select("id")
          .eq("action_type", "shuffle_signature")
          .contains("action_details", { exam_id: exam.id, signature });
        if (!data || data.length === 0) {
          break;
        }
        shuffled = shuffleQuestionsBySection(questions);
        signature = buildSignature(shuffled.map((q) => q.id));
        attempts += 1;
      }

      const mappings = shuffled.map((question) => ({
        questionId: question.id,
        optionOrder: buildOptionOrder(question)
      }));
      await storeShuffleMapping(session.id, mappings);
      await insertAuditLog({
        studentId: session.student_id,
        sessionId: session.id,
        actionType: "shuffle_signature",
        actionDetails: { exam_id: exam.id, signature, preview: shuffled.slice(0, 5).map((q) => q.id) }
      });
      orderedQuestions = shuffled.map((question) => {
        const mapping = mappings.find((item) => item.questionId === question.id);
        return applyOptionOrder(question, mapping?.optionOrder ?? null);
      });
    }

    const startedSession = session.started_at ? session : await updateSessionStart(session.id);

    return NextResponse.json({
      exam,
      session: startedSession,
      questions: orderedQuestions.map((question, index) => ({
        id: question.id,
        displayNumber: index + 1,
        question_text: question.question_text,
        question_type: question.question_type,
        option_a: question.option_a,
        option_b: question.option_b,
        option_c: question.option_c,
        option_d: question.option_d,
        marks: question.marks,
        subject: question.subject,
        topic: question.topic,
        image_url: question.image_url
      }))
    });
  } catch (error) {
    console.error("start exam error", error);
    const message = error instanceof Error ? error.message : "Unable to start exam.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
