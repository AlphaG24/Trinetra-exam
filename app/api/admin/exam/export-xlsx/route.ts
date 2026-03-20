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

  const studentMap = new Map((students ?? []).map((item) => [item.id, item]));
  const sessionMap = new Map((sessions ?? []).map((item) => [item.id, item]));

  const rows = (results ?? []).map((result) => {
    const student = studentMap.get(result.student_id);
    const session = sessionMap.get(result.session_id);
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
