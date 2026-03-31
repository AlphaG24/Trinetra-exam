import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const examId = request.nextUrl.searchParams.get("examId");
  if (!examId) {
    return NextResponse.json({ error: "Missing examId." }, { status: 400 });
  }

  try {
    const baseSelect = [
      "id",
      "student_id",
      "exam_id",
      "status",
      "submission_type",
      "violation_count",
      "started_at",
      "submitted_at",
      "allocated_duration",
      "students (name, roll_number, email)",
      "exam_results (marks_obtained, total_marks_possible, percentage)"
    ].join(", ");

    let { data, error } = await supabaseAdmin
      .from("exam_sessions")
      .select(
        [
          baseSelect,
          "re_entry_allowed",
          "re_entry_count",
          "re_entry_type",
          "time_override_minutes"
        ].join(", ")
      )
      .eq("exam_id", examId)
      .order("started_at", { ascending: false });

    if (error && /re_entry_|time_override_minutes/i.test(error.message)) {
      const retry = await supabaseAdmin
        .from("exam_sessions")
        .select(baseSelect)
        .eq("exam_id", examId)
        .order("started_at", { ascending: false });
      data = retry.data ?? [];
      error = retry.error;
    }

    if (error) {
      throw new Error(error.message);
    }

    const rows = (data ?? []) as Array<any>;
    const attempts = rows.map((row) => {
      const startedAt = row.started_at ? new Date(row.started_at).getTime() : null;
      const endedAt = row.submitted_at ? new Date(row.submitted_at).getTime() : null;
      const now = Date.now();
      const timeUsedSeconds = startedAt ? Math.max(0, Math.floor(((endedAt ?? now) - startedAt) / 1000)) : 0;
      const results = Array.isArray(row.exam_results) ? row.exam_results[0] : row.exam_results ?? null;
      return {
        id: row.id,
        studentId: row.student_id,
        status: row.status,
        submissionType: row.submission_type,
        violationCount: row.violation_count ?? 0,
        startedAt: row.started_at,
        submittedAt: row.submitted_at,
        allocatedDuration: row.allocated_duration,
        reEntryAllowed: row.re_entry_allowed ?? false,
        reEntryCount: row.re_entry_count ?? 0,
        reEntryType: row.re_entry_type ?? null,
        timeOverrideMinutes: row.time_override_minutes ?? null,
        student: row.students,
        result: results
          ? {
              marksObtained: results.marks_obtained,
              totalMarks: results.total_marks_possible,
              percentage: results.percentage
            }
          : null,
        timeUsedSeconds
      };
    });

    return NextResponse.json({ attempts });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load attempts.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
