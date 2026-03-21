import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";
import * as XLSX from "xlsx";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  const admin = await getSessionUser(token, "admin");
  if (!admin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const examId = request.nextUrl.searchParams.get("examId");
  if (!examId) {
    return NextResponse.json({ error: "Missing examId." }, { status: 400 });
  }

  const { data: results, error } = await supabaseAdmin
    .from("exam_results")
    .select("session_id, student_id, total_questions, correct, wrong, unattempted, marks_obtained, percentage, total_time_taken")
    .eq("exam_id", examId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  const sessionIds = (results ?? []).map((row) => row.session_id);
  const studentIds = (results ?? []).map((row) => row.student_id);

  const { data: students } = await supabaseAdmin
    .from("students")
    .select("id, name, roll_number, email, branch, section")
    .in("id", studentIds.length ? studentIds : ["00000000-0000-0000-0000-000000000000"]);

  const { data: sessions } = await supabaseAdmin
    .from("exam_sessions")
    .select("id, violation_count, submission_type, submitted_at")
    .in("id", sessionIds.length ? sessionIds : ["00000000-0000-0000-0000-000000000000"]);

  const { data: responses } = await supabaseAdmin
    .from("student_responses")
    .select("session_id, selected_option, questions!inner(question_type, correct_option, exam_id)")
    .in("session_id", sessionIds.length ? sessionIds : ["00000000-0000-0000-0000-000000000000"])
    .eq("questions.exam_id", examId);

  const studentMap = new Map((students ?? []).map((item) => [item.id, item]));
  const sessionMap = new Map((sessions ?? []).map((item) => [item.id, item]));
  const responseStats = new Map<string, {
    mcqAttempted: number;
    msqAttempted: number;
    natAttempted: number;
    mcqWrong: number;
    msqWrong: number;
    natWrong: number;
  }>();

  const normalizeAnswer = (value: string, type: string) => {
    const trimmed = value.trim();
    if (type === "msq") {
      return trimmed
        .split(",")
        .map((item) => item.trim().toUpperCase())
        .filter(Boolean)
        .sort()
        .join(",");
    }
    return trimmed;
  };

  for (const response of responses ?? []) {
    const selected = (response as { selected_option?: string | null }).selected_option ?? "";
    if (!selected || !selected.trim()) {
      continue;
    }
    const question = (response as { questions?: { question_type?: string; correct_option?: string | null } }).questions;
    const type = question?.question_type ?? "mcq";
    const correct = question?.correct_option ?? "";
    const sessionId = (response as { session_id?: string }).session_id;
    if (!sessionId) {
      continue;
    }
    const stats = responseStats.get(sessionId) ?? {
      mcqAttempted: 0,
      msqAttempted: 0,
      natAttempted: 0,
      mcqWrong: 0,
      msqWrong: 0,
      natWrong: 0
    };
    const normalizedSelected = normalizeAnswer(selected, type);
    const normalizedCorrect = normalizeAnswer(correct, type);
    if (type === "mcq") {
      stats.mcqAttempted += 1;
      if (normalizedSelected !== normalizedCorrect) {
        stats.mcqWrong += 1;
      }
    } else if (type === "msq") {
      stats.msqAttempted += 1;
      if (normalizedSelected !== normalizedCorrect) {
        stats.msqWrong += 1;
      }
    } else {
      stats.natAttempted += 1;
      if (normalizedSelected !== normalizedCorrect) {
        stats.natWrong += 1;
      }
    }
    responseStats.set(sessionId, stats);
  }

  const rows = (results ?? []).map((result) => {
    const student = studentMap.get(result.student_id);
    const session = sessionMap.get(result.session_id);
    const stats = responseStats.get(result.session_id) ?? {
      mcqAttempted: 0,
      msqAttempted: 0,
      natAttempted: 0,
      mcqWrong: 0,
      msqWrong: 0,
      natWrong: 0
    };
    return {
      Name: student?.name ?? "",
      "Roll No": student?.roll_number ?? "",
      Email: student?.email ?? "",
      Branch: student?.branch ?? "",
      Section: student?.section ?? "",
      Score: result.marks_obtained ?? 0,
      "Total Questions": result.total_questions ?? 0,
      Correct: result.correct ?? 0,
      Wrong: result.wrong ?? 0,
      Unattempted: result.unattempted ?? 0,
      "MCQ Attempted": stats.mcqAttempted,
      "MSQ Attempted": stats.msqAttempted,
      "NAT Attempted": stats.natAttempted,
      "MCQ Wrong": stats.mcqWrong,
      "MSQ Wrong": stats.msqWrong,
      "NAT Wrong": stats.natWrong,
      Percentage: result.percentage ?? 0,
      Rank: "",
      "Violation Count": session?.violation_count ?? 0,
      "Submission Type": session?.submission_type ?? "",
      "Time Taken (sec)": result.total_time_taken ?? 0,
      "Submission Time": session?.submitted_at ?? ""
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Exam Results");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });

  return new NextResponse(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="trinetra-exam-${examId}.xlsx"`
    }
  });
}
