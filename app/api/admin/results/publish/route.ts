import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";
import { sendResultEmail } from "@/lib/email";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const admin = await getSessionUser(token, "admin");
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as { examId?: string };
  if (!payload.examId) {
    return NextResponse.json({ error: "Missing examId." }, { status: 400 });
  }

  try {
    const { data: exam, error: examError } = await supabaseAdmin.from("exams").select("*").eq("id", payload.examId).single();
    if (examError || !exam) {
      throw new Error(examError?.message ?? "Exam not found.");
    }

    const { data: results, error: resultError } = await supabaseAdmin
      .from("exam_results")
      .select("*")
      .eq("exam_id", payload.examId)
      .eq("result_status", "calculated");
    if (resultError) {
      throw new Error(resultError.message);
    }

    const { data: questions } = await supabaseAdmin
      .from("questions")
      .select("id, question_text, correct_option, marks, question_type")
      .eq("exam_id", payload.examId);
    const questionMap = new Map((questions ?? []).map((q) => [q.id, q]));

    let sentCount = 0;
    const emailsEnabled = String(process.env.RESULT_EMAILS_ENABLED ?? "true").toLowerCase() === "true";
    for (const result of results ?? []) {
      const { data: student } = await supabaseAdmin.from("students").select("*").eq("id", result.student_id).single();
      if (!student) {
        continue;
      }
      const { data: responses } = await supabaseAdmin
        .from("student_responses")
        .select("question_id, selected_option, time_spent")
        .eq("session_id", result.session_id);

      const breakdown = (responses ?? []).map((response, index) => {
        const question = questionMap.get(response.question_id);
        const correctAnswer = question?.correct_option ?? "";
        const studentAnswer = response.selected_option ?? "";
        let status: "Correct" | "Wrong" | "Unattempted" = "Unattempted";
        let marks = 0;
        if (studentAnswer) {
          if (studentAnswer === correctAnswer) {
            status = "Correct";
            marks = Number(question?.marks ?? 0);
          } else {
            status = "Wrong";
            if (question?.question_type === "mcq") {
              marks = Number((question?.marks ?? 0) * -1 / 3);
            } else {
              marks = 0;
            }
          }
        }
        return {
          number: index + 1,
          prompt: question?.question_text ?? "",
          correctAnswer,
          response: studentAnswer || "-",
          status,
          marks
        };
      });

      if (emailsEnabled) {
        await sendResultEmail({
          to: student.email,
          studentName: student.name,
          testTitle: exam.title,
          score: Number(result.marks_obtained ?? 0),
          totalMarks: Number(result.total_marks_possible ?? exam.total_marks),
          correctCount: Number(result.correct ?? 0),
          wrongCount: Number(result.wrong ?? 0),
          skippedCount: Number(result.unattempted ?? 0),
          timeSpentSeconds: Number(result.total_time_taken ?? 0),
          completedAt: result.calculated_at ?? new Date().toISOString(),
          percentage: Number(result.percentage ?? 0),
          rank: result.rank,
          percentile: result.percentile,
          breakdown,
          averageTime: Number(result.average_time_per_question ?? 0)
        });
      }

      await supabaseAdmin
        .from("exam_results")
        .update({ result_status: "published", result_published_at: new Date().toISOString() })
        .eq("id", result.id);
      sentCount += emailsEnabled ? 1 : 0;
    }

    return NextResponse.json({ ok: true, sentCount });
  } catch (error) {
    console.error("publish results error", error);
    const message = error instanceof Error ? error.message : "Unable to publish results.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
