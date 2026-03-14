import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE } from "@/lib/auth";
import { getAccessibleTestsForUser, getSessionUser } from "@/lib/db";

export async function GET(request: NextRequest) {
  const token = request.cookies.get(USER_SESSION_COOKIE)?.value;
  const user = await getSessionUser(token, ["student", "contributor"]);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const subject = request.nextUrl.searchParams.get("subject") ?? undefined;
  const search = request.nextUrl.searchParams.get("search") ?? undefined;
  const tests = await getAccessibleTestsForUser(user.id, { subject, search });
  return NextResponse.json({ tests });
}
