import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { createCoupon, createSeries, deleteSeries, getAdminCommerceOverview, getSessionUser, reviewContributorListing } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";
import type { CreateCouponPayload, CreateSeriesPayload } from "@/lib/types";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function GET(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const overview = await getAdminCommerceOverview();

  try {
    const { data: feedbackRows } = await supabaseAdmin
      .from("feedback")
      .select("id, student_id, difficulty_rating, ui_experience_rating, calculator_rating, overall_experience, would_recommend, technical_issues, suggestions, positive_feedback, submitted_at")
      .order("submitted_at", { ascending: false });

    if (feedbackRows?.length) {
      const studentIds = Array.from(new Set(feedbackRows.map((row) => row.student_id)));
      const { data: students } = await supabaseAdmin
        .from("students")
        .select("id, name, email")
        .in("id", studentIds);
      const studentMap = new Map((students ?? []).map((student) => [student.id, student]));

      const examFeedback = feedbackRows.map((row) => {
        const student = studentMap.get(row.student_id);
        const messageParts = [
          `Difficulty: ${row.difficulty_rating ?? "-"}/5`,
          `UI/UX: ${row.ui_experience_rating ?? "-"}/5`,
          `Calculator: ${row.calculator_rating ?? "-"}/5`,
          `Overall: ${row.overall_experience ?? "-"}/5`,
          `Recommend: ${row.would_recommend ?? "-"}/5`,
          row.positive_feedback ? `Positive: ${row.positive_feedback}` : "",
          row.suggestions ? `Suggestions: ${row.suggestions}` : "",
          row.technical_issues ? `Issues: ${row.technical_issues}` : ""
        ].filter(Boolean);
        return {
          id: row.id,
          name: student?.name ?? "Student",
          email: student?.email ?? "",
          role: "student" as const,
          rating: Number(row.overall_experience ?? 0),
          message: messageParts.length ? messageParts.join(" | ") : "Submitted exam feedback.",
          createdAt: row.submitted_at ?? new Date().toISOString(),
          source: "exam" as const
        };
      });

      overview.feedbackEntries = [
        ...examFeedback,
        ...overview.feedbackEntries.map((entry) => ({ ...entry, source: "site" as const }))
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
  } catch {
    // Ignore supabase feedback failures.
  }

  return NextResponse.json(overview);
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await request.json()) as { action?: string; payload?: unknown };
  try {
    if (body.action === "create-series") {
      await createSeries(body.payload as CreateSeriesPayload, user.id);
      return NextResponse.json(await getAdminCommerceOverview(), { status: 201 });
    }
    if (body.action === "create-coupon") {
      await createCoupon(body.payload as CreateCouponPayload, user.id);
      return NextResponse.json(await getAdminCommerceOverview(), { status: 201 });
    }
    if (body.action === "review-listing") {
      const payload = body.payload as { listingId: string; status: "approved" | "rejected"; adminNote?: string };
      await reviewContributorListing(payload.listingId, payload.status, payload.adminNote);
      return NextResponse.json(await getAdminCommerceOverview());
    }
    if (body.action === "delete-series") {
      const payload = body.payload as { seriesId: string };
      await deleteSeries(payload.seriesId);
      return NextResponse.json(await getAdminCommerceOverview());
    }
    return NextResponse.json({ error: "Unknown admin commerce action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to complete admin commerce action.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
