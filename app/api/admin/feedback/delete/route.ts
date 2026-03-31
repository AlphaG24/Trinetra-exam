import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE } from "@/lib/auth";
import { deleteFeedbackEntries, getAdminCommerceOverview, getSessionUser } from "@/lib/db";
import { supabaseAdmin } from "@/lib/supabaseClient";

export const runtime = "nodejs";

async function requireAdmin(request: NextRequest) {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE)?.value;
  return getSessionUser(token, "admin");
}

export async function POST(request: NextRequest) {
  const user = await requireAdmin(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const payload = (await request.json()) as { items?: Array<{ id: string; source?: "site" | "exam" }> };
  const items = payload.items ?? [];
  if (!items.length) {
    return NextResponse.json({ error: "No feedback selected." }, { status: 400 });
  }

  try {
    const examIds = items.filter((item) => item.source === "exam").map((item) => item.id);
    const siteIds = items.filter((item) => item.source !== "exam").map((item) => item.id);

    if (examIds.length) {
      const { error } = await supabaseAdmin.from("feedback").delete().in("id", examIds);
      if (error) {
        throw new Error(error.message);
      }
    }

    if (siteIds.length) {
      await deleteFeedbackEntries(siteIds);
    }

    return NextResponse.json(await getAdminCommerceOverview());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete feedback.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
