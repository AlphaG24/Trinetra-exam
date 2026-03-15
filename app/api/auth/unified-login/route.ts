import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, USER_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { authenticateAdmin, authenticateUser, createSession } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";

type UnifiedLoginPayload = {
  email?: string;
  password?: string;
  next?: string;
};

function sanitizeNext(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return null;
  if (trimmed.startsWith("//")) return null;
  // Avoid obvious traversal / malformed redirects.
  if (trimmed.includes("\\")) return null;
  return trimmed;
}

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as UnifiedLoginPayload;
  const email = typeof payload.email === "string" ? payload.email.trim() : "";
  const password = typeof payload.password === "string" ? payload.password : "";

  if (!email || !password) {
    return NextResponse.json({ error: "Email and password are required." }, { status: 400 });
  }

  const desiredNext = sanitizeNext(payload.next);

  const admin = await authenticateAdmin({ email, password });
  if (admin) {
    const session = await createSession(admin);
    const redirectTo = desiredNext && desiredNext.startsWith("/admin") ? desiredNext : "/admin";
    const response = NextResponse.json({
      role: "admin",
      redirectTo,
      user: toPublicUser(admin)
    });
    response.cookies.set({ name: ADMIN_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
    response.cookies.set({ name: USER_SESSION_COOKIE, value: "", path: "/", maxAge: 0 });
    return response;
  }

  const user = await authenticateUser({ email, password });
  if (!user) {
    return NextResponse.json({ error: "Invalid credentials." }, { status: 401 });
  }

  const session = await createSession(user);
  const safeNext = desiredNext && !desiredNext.startsWith("/admin") ? desiredNext : "/student";
  const response = NextResponse.json({
    role: user.role,
    redirectTo: safeNext,
    user: toPublicUser(user)
  });
  response.cookies.set({ name: USER_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
  response.cookies.set({ name: ADMIN_SESSION_COOKIE, value: "", path: "/", maxAge: 0 });
  return response;
}

