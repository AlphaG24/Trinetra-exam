import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { authenticateAdmin, createSession } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";
import type { AdminLoginPayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as AdminLoginPayload;
  const user = await authenticateAdmin(payload);
  if (!user) {
    return NextResponse.json({ error: "Invalid admin credentials." }, { status: 401 });
  }

  const session = await createSession(user);
  const response = NextResponse.json({ user: toPublicUser(user) });
  response.cookies.set({ name: ADMIN_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
  return response;
}
