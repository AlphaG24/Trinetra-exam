import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { authenticateUser, createSession } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";
import type { StudentAuthPayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as StudentAuthPayload;
  if (!payload.email || !payload.password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const user = await authenticateUser(payload);
  if (!user) {
    return NextResponse.json({ error: "Invalid student or contributor credentials." }, { status: 401 });
  }

  const session = await createSession(user);
  const response = NextResponse.json({ user: toPublicUser(user) });
  response.cookies.set({ name: USER_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
  return response;
}
