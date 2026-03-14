import { NextRequest, NextResponse } from "next/server";
import { USER_SESSION_COOKIE, baseCookieOptions } from "@/lib/auth";
import { authenticateOrCreateGoogleUser, createSession } from "@/lib/db";
import { toPublicUser } from "@/lib/public-user";
import type { GoogleAuthPayload } from "@/lib/types";

type GoogleTokenInfo = {
  aud?: string;
  email?: string;
  email_verified?: string;
  name?: string;
};

export async function POST(request: NextRequest) {
  const payload = (await request.json()) as GoogleAuthPayload;
  if (!payload.idToken) {
    return NextResponse.json({ error: "Google credential is required." }, { status: 400 });
  }

  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId) {
    return NextResponse.json({ error: "Google sign-in is not configured on the server." }, { status: 500 });
  }

  try {
    const verifyResponse = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(payload.idToken)}`, {
      method: "GET",
      cache: "no-store"
    });
    const tokenInfo = (await verifyResponse.json()) as GoogleTokenInfo & { error_description?: string };

    if (!verifyResponse.ok) {
      throw new Error(tokenInfo.error_description || "Unable to verify Google account.");
    }
    if (tokenInfo.aud !== clientId) {
      throw new Error("Google client ID mismatch.");
    }
    if (tokenInfo.email_verified !== "true" || !tokenInfo.email || !tokenInfo.name) {
      throw new Error("Verified Google email is required.");
    }

    const user = await authenticateOrCreateGoogleUser({
      email: tokenInfo.email,
      name: tokenInfo.name,
      year: payload.year,
      role: payload.role,
      referredByCode: payload.referredByCode
    });

    const session = await createSession(user);
    const response = NextResponse.json({ user: toPublicUser(user) });
    response.cookies.set({ name: USER_SESSION_COOKIE, value: session.token, ...baseCookieOptions });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Google sign-in failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
