import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE } from "@/lib/auth";
import {
  fetchExam,
  fetchSessionByToken,
  fetchStudent,
  getMappings,
  insertAuditLog,
  mapSelectedOption,
  updateSessionStatus,
  upsertExamResult,
  upsertResponses
} from "@/lib/exam-supabase";
import { supabaseAdmin } from "@/lib/supabaseClient";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  if (!token) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const payload = (await request.json()) as {
      submissionMode?: "manual" | "auto_violation" | "auto_timeout" | "auto_time_up" | "timeout_no_resume";
      responses?: Array<{
        displayNumber: number;
        selectedOption: string | null;
        markedForReview: boolean;
        timeSpent: number;
        firstVisitedAt?: string | null;
        answerChangeCount?: number;
      }>;
    };

    const session = await fetchSessionByToken(token);
    if (!session) {
      return NextResponse.json({ error: "Session not found." }, { status: 404 });
    }
    const exam = await fetchExam(session.exam_id);
    const student = await fetchStudent(session.student_id);

    const mappingRows = await getMappings(session.id);
    const map = new Map(mappingRows.map((row) => [row.shuffled_position, row]));
    const mappedResponses = (payload.responses ?? [])
      .map((response) => ({
        questionId: map.get(response.displayNumber)?.original_question_id,
        selectedOption: mapSelectedOption(
          response.selectedOption,
          map.get(response.displayNumber)?.option_order ?? null
        ),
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

    if (mappedResponses.length) {
      await upsertResponses(session.id, mappedResponses);
    }

    const { data: responseRows } = await supabaseAdmin
      .from("student_responses")
      .select("question_id, selected_option, marked_for_review, time_spent")
      .eq("session_id", session.id);

    const { data: questionRows } = await supabaseAdmin
      .from("questions")
      .select("id, correct_option, marks, question_type")
      .eq("exam_id", session.exam_id);

    const responseMap = mappedResponses.length
      ? new Map(mappedResponses.map((row) => [row.questionId, { selected_option: row.selectedOption, marked_for_review: row.markedForReview }]))
      : new Map((responseRows ?? []).map((row) => [row.question_id, row]));

    let attempted = 0;
    let correct = 0;
    let wrong = 0;
    let marksObtained = 0;

    for (const question of questionRows ?? []) {
      const response = responseMap.get(question.id);
      const rawAnswer = response?.selected_option ?? "";
      const answer = rawAnswer?.toString().trim();
      if (!answer) {
        continue;
      }
      attempted += 1;

      const isCorrect = isAnswerCorrect(question.question_type, answer, question.correct_option ?? "");
      if (isCorrect) {
        correct += 1;
        marksObtained += Number(question.marks ?? 0);
      } else {
        wrong += 1;
        if (String(question.question_type).toLowerCase() === "mcq") {
          marksObtained += Number(question.marks ?? 0) * -1 / 3;
        }
      }
    }

    const markedForReviewCount = (responseRows ?? []).filter((row) => row.marked_for_review).length;
    const totalQuestions = questionRows?.length ? questionRows.length : exam.total_questions;
    const unattempted = Math.max(0, totalQuestions - attempted);
    const totalTime = session.started_at ? Math.max(0, Math.floor((Date.now() - new Date(session.started_at).getTime()) / 1000)) : 0;
    const averageTime = totalQuestions > 0 ? totalTime / totalQuestions : 0;
    const totalMarksPossible = exam.total_marks > 0
      ? exam.total_marks
      : (questionRows ?? []).reduce((sum, question) => sum + Number(question.marks ?? 0), 0);
    const percentage = totalMarksPossible > 0 ? (marksObtained / totalMarksPossible) * 100 : 0;

    await upsertExamResult({
      sessionId: session.id,
      studentId: session.student_id,
      examId: session.exam_id,
      totalQuestions,
      attempted,
      unattempted,
      correct,
      wrong,
      markedForReviewCount,
      marksObtained: Number(marksObtained ?? 0),
      totalMarksPossible,
      percentage: Number(percentage.toFixed(2)),
      totalTimeTaken: totalTime,
      averageTimePerQuestion: Number(averageTime.toFixed(2))
    });

    const submissionMode = payload.submissionMode ?? "manual";
    await updateSessionStatus(session.id, submissionMode === "manual" ? "completed" : "auto_submitted", submissionMode);
    await insertAuditLog({
      studentId: session.student_id,
      sessionId: session.id,
      actionType: "exam_submitted",
      actionDetails: { submissionMode, correct, wrong, unattempted, score: marksObtained },
      success: true
    });

    const response = NextResponse.json({
      success: true,
      message: "Your exam has been submitted successfully. Results will be published by the college.",
      submissionDetails: {
        studentName: student.name,
        rollNumber: student.roll_number,
        email: student.email,
        submittedAt: new Date().toISOString(),
        examTitle: exam.title
      },
      showFeedbackForm: exam.feedback_enabled !== false,
      feedbackMandatory: exam.feedback_mandatory === true
    });
    return response;
  } catch (error) {
    console.error("submit error", error);
    const message = error instanceof Error ? error.message : "Unable to submit exam.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

function isAnswerCorrect(questionType: string, selected: string, correct: string) {
  const normalizedSelected = selected.trim();
  const normalizedCorrect = correct.trim();
  const normalizedType = String(questionType ?? "").toLowerCase();

  if (normalizedType === "numerical") {
    const selectedNumber = Number(normalizedSelected);
    const correctNumber = Number(normalizedCorrect);
    if (!Number.isNaN(selectedNumber) && !Number.isNaN(correctNumber)) {
      return Math.abs(selectedNumber - correctNumber) <= 1e-6;
    }
    return normalizedSelected === normalizedCorrect;
  }

  if (normalizedType === "msq") {
    const selectedSet = normalizeMultiAnswer(normalizedSelected);
    const correctSet = normalizeMultiAnswer(normalizedCorrect);
    if (selectedSet.length !== correctSet.length) {
      return false;
    }
    return selectedSet.every((value, index) => value === correctSet[index]);
  }

  return normalizedSelected.toUpperCase() === normalizedCorrect.toUpperCase();
}

function normalizeMultiAnswer(value: string) {
  return value
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean)
    .sort();
}
