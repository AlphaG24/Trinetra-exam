import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { createSession, registerUser } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";
import type { StudentRegisterPayload } from "@/lib/types";

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as StudentRegisterPayload;

  if (!payload.name || !payload.email || !payload.password || !payload.year || !payload.role) {
    return NextResponse.json({ error: "Missing registration fields." }, { status: 400 });
  }

  try {
    const user = await registerUser(payload);
    const session = await createSession(user);
    const response = NextResponse.json({ user: toPublicUser(user) }, { status: 201 });
    response.cookies.set({ name: USER_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to register user.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
