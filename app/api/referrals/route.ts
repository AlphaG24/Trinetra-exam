import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { getReferralSummary, getSessionUser } from "@/lib/db";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const summary = await getReferralSummary(user.id);
  return NextResponse.json(summary);
}
