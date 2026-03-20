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

  type ExamRow = {
    id: string;
    title: string;
    total_questions: number;
    duration_minutes: number;
    total_marks: number;
    is_active: boolean;
    created_at: string | null;
    scheduled_start_at?: string | null;
  };

  let { data, error } = await supabaseAdmin
    .from("exams")
    .select("id, title, total_questions, duration_minutes, total_marks, is_active, created_at, scheduled_start_at")
    .order("created_at", { ascending: false });

  if (error && error.message.includes("scheduled_start_at")) {
    const retry = await supabaseAdmin
      .from("exams")
      .select("id, title, total_questions, duration_minutes, total_marks, is_active, created_at")
      .order("created_at", { ascending: false });
    data = (retry.data ?? []).map((row) => ({ ...row, scheduled_start_at: null }));
    error = retry.error;
  }

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ exams: (data ?? []) as ExamRow[] });
}
