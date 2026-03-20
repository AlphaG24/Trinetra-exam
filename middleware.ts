import { NextRequest, NextResponse } from "next/server";

type RateWindow = {
  count: number;
  resetAt: number;
};

const windows = (globalThis as typeof globalThis & { __trinetraRateWindows?: Map<string, RateWindow> }).__trinetraRateWindows ?? new Map<string, RateWindow>();
(globalThis as typeof globalThis & { __trinetraRateWindows?: Map<string, RateWindow> }).__trinetraRateWindows = windows;

const ROUTE_LIMITS: Array<{ prefix: string; limit: number; windowMs: number }> = [
  { prefix: "/api/auth/login", limit: 10, windowMs: 60_000 },
  { prefix: "/api/auth/register", limit: 8, windowMs: 60_000 },
  { prefix: "/api/auth/google", limit: 12, windowMs: 60_000 },
  { prefix: "/api/admin/login", limit: 10, windowMs: 60_000 },
  { prefix: "/api/admin/assets", limit: 20, windowMs: 60_000 },
  { prefix: "/api/exam", limit: 120, windowMs: 60_000 },
  { prefix: "/api/adaptive/session", limit: 80, windowMs: 60_000 },
  { prefix: "/api/attempts", limit: 120, windowMs: 60_000 },
  { prefix: "/api/purchases", limit: 30, windowMs: 60_000 }
];

function getClientIp(request: NextRequest) {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || "unknown";
  }
  return request.headers.get("x-real-ip") || "unknown";
}

export function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const rule = ROUTE_LIMITS.find((item) => pathname.startsWith(item.prefix));
  if (!rule) {
    return NextResponse.next();
  }

  const now = Date.now();
  const key = `${rule.prefix}:${getClientIp(request)}`;
  const current = windows.get(key);

  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + rule.windowMs });
    return NextResponse.next();
  }

  if (current.count >= rule.limit) {
    const retryAfter = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfter) }
      }
    );
  }

  current.count += 1;
  windows.set(key, current);
  return NextResponse.next();
}

export const config = {
  matcher: ["/api/:path*"]
};
