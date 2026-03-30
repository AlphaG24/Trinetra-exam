import { NextRequest, NextResponse } from "next/server";
import { EXAM_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { activateReentrySession, createSession, fetchExam, fetchStudentByRoll, insertAuditLog, upsertStudent } from "@/lib/exam-supabase";
import { supabaseAdmin } from "@/lib/supabaseClient";
import { sendRegistrationEmail } from "@/lib/email";

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as {
    examId?: string;
    fullName?: string;
    rollNumber?: string;
    email?: string;
    branch?: string;
    section?: string;
  };

  if (!payload.examId || !payload.fullName || !payload.rollNumber || !payload.email || !payload.branch || !payload.section) {
    return NextResponse.json({ error: "Missing required registration fields." }, { status: 400 });
  }

  try {
    const exam = await fetchExam(payload.examId);
    if (!exam.is_active) {
      return NextResponse.json({ error: "This exam is not active." }, { status: 400 });
    }

    const rollNumber = payload.rollNumber.trim();
    const existingStudent = await fetchStudentByRoll(rollNumber);
    const student = existingStudent ?? await upsertStudent({
      name: payload.fullName.trim(),
      rollNumber,
      email: payload.email.trim(),
      branch: payload.branch.trim(),
      section: payload.section.trim()
    });

    const { data: existingSessions } = await supabaseAdmin
      .from("exam_sessions")
      .select("*")
      .eq("student_id", student.id)
      .eq("exam_id", payload.examId)
      .order("started_at", { ascending: false });

    const activeSession = existingSessions?.find((session) => session.status === "active");
    const completedSession = existingSessions?.find((session) => session.status !== "active");
    if (completedSession?.re_entry_allowed) {
      const reEntryType = completedSession.re_entry_type === "reset" ? "reset" : "resume";
      const overrideMinutes = completedSession.time_override_minutes ?? null;
      let allocatedMinutes = exam.duration_minutes;
      if (reEntryType === "resume") {
        if (overrideMinutes) {
          allocatedMinutes = overrideMinutes;
        } else if (completedSession.started_at) {
          const startedAt = new Date(completedSession.started_at).getTime();
          const endedAt = completedSession.submitted_at ? new Date(completedSession.submitted_at).getTime() : Date.now();
          const usedSeconds = Math.max(0, Math.floor((endedAt - startedAt) / 1000));
          const remainingSeconds = Math.max(60, exam.duration_minutes * 60 - usedSeconds);
          allocatedMinutes = Math.max(1, Math.ceil(remainingSeconds / 60));
        }
      } else {
        allocatedMinutes = overrideMinutes ?? exam.duration_minutes;
      }

      await activateReentrySession({
        sessionId: completedSession.id,
        allocatedMinutes,
        resetAnswers: reEntryType === "reset",
        nextReentryCount: (completedSession.re_entry_count ?? 0) + 1
      });

      await insertAuditLog({
        studentId: student.id,
        sessionId: completedSession.id,
        actionType: "exam_reentry",
        actionDetails: { examId: payload.examId, rollNumber, mode: reEntryType }
      });

      const response = NextResponse.json({
        status: "active",
        student,
        exam,
        session: { id: completedSession.id, token: completedSession.session_token },
        reentryReset: reEntryType === "reset"
      });
      response.cookies.set({ name: EXAM_SESSION_COOKIE, value: completedSession.session_token, ...baseCookieOptions });
      return response;
    }
    if (completedSession) {
      return NextResponse.json({ status: "completed", student, exam });
    }

    let sessionToken: string;
    let sessionId: string;
    if (activeSession) {
      sessionToken = activeSession.session_token;
      sessionId = activeSession.id;
    } else {
      const forwardedFor = request.headers.get("x-forwarded-for") ?? "";
      const ipAddress = forwardedFor.split(",")[0]?.trim() || null;
      const created = await createSession({
        studentId: student.id,
        examId: payload.examId,
        durationMinutes: exam.duration_minutes,
        maxViolations: Math.max(exam.max_violations ?? 3, 3),
        ipAddress,
        userAgent: request.headers.get("user-agent") ?? null
      });
      sessionToken = created.sessionToken;
      sessionId = created.sessionId;
    }

    await insertAuditLog({
      studentId: student.id,
      sessionId,
      actionType: "exam_register",
      actionDetails: { examId: payload.examId, rollNumber }
    });

    try {
      await sendRegistrationEmail({
        to: student.email,
        studentName: student.name,
        examTitle: exam.title,
        rollNumber
      });
    } catch {
      // Ignore email failures for registration.
    }

    const response = NextResponse.json({
      status: "active",
      student,
      exam,
      session: { id: sessionId, token: sessionToken }
    });
    response.cookies.set({ name: EXAM_SESSION_COOKIE, value: sessionToken, ...baseCookieOptions });
    return response;
  } catch (error) {
    console.error("register exam error", error);
    const message = error instanceof Error ? error.message : "Unable to register for this exam.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
