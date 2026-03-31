import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import {
  applyOptionOrder,
  fetchExam,
  fetchQuestions,
  fetchSessionByToken,
  fetchStudent,
  getMappings,
  mapSelectedOptionToDisplay
} from "@/lib/exam-supabase";
import { supabaseAdmin } from "@/lib/supabaseClient";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ status: "none" });
  }

  try {
    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ status: "none" });
    }
    const examId = request.nextUrl.searchParams.get("examId");
    if (examId && session.exam_id !== examId) {
      return NextResponse.json({ status: "none" });
    }

    const student = await fetchStudent(session.student_id);
    const exam = await fetchExam(session.exam_id);

    if (session.status !== "active") {
      return NextResponse.json({ status: "completed", student, exam, session });
    }

    const mapping = await getMappings(session.id);
    const questions = await fetchQuestions(session.exam_id);
    const questionMap = new Map(questions.map((question) => [question.id, question]));
    const ordered = mapping.length
      ? mapping
          .map((row) => {
            const question = questionMap.get(row.original_question_id);
            if (!question) return null;
            return applyOptionOrder(question, row.option_order ?? null);
          })
          .filter(Boolean)
      : questions;
    const { data: responses } = await supabaseAdmin
      .from("student_responses")
      .select("question_id, selected_option, marked_for_review, time_spent, first_visited_at, answer_change_count")
      .eq("session_id", session.id);
    const optionOrderByQuestion = new Map(
      mapping.map((row) => [row.original_question_id, row.option_order ?? null])
    );
    const displayResponses = (responses ?? []).map((row) => ({
      ...row,
      selected_option: mapSelectedOptionToDisplay(row.selected_option ?? null, optionOrderByQuestion.get(row.question_id))
    }));

    return NextResponse.json({
      status: "active",
      student,
      exam,
      session,
      mapping,
      responses: displayResponses,
      questions: (ordered as typeof questions).map((question, index) => ({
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
    console.error("exam session error", error);
    const message = error instanceof Error ? error.message : "Unable to load exam session.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
