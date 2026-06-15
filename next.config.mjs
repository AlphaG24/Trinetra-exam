import path from "node:path";

/** @type {import('next').NextConfig} */
const nextConfig = {
  typedRoutes: true,
  outputFileTracingRoot: path.join(process.cwd()),
  async headers() {
    const isProd = process.env.NODE_ENV === "production";
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
    const shouldUpgrade = siteUrl.startsWith("https://") || process.env.FORCE_HTTPS === "true";
    const supabaseOrigin = (() => {
      const raw = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
      try {
        return raw ? new URL(raw).origin : "";
      } catch {
        return "";
      }
    })();
    const supabaseWsOrigin = supabaseOrigin
      ? supabaseOrigin.replace(/^https:/, "wss:").replace(/^http:/, "ws:")
      : "";
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
          ...(isProd
            ? [
              {
                key: "Content-Security-Policy",
                value:
                  [
                    "default-src 'self'",
                    "script-src 'self' 'unsafe-inline' https://accounts.google.com https://apis.google.com https://checkout.razorpay.com",
                    "style-src 'self' 'unsafe-inline'",
                    ["img-src 'self' data: blob:", supabaseOrigin].filter(Boolean).join(" "),
                    "font-src 'self' data:",
                    "frame-src 'self' https://accounts.google.com https://checkout.razorpay.com",
                    [
                      "connect-src 'self' https://oauth2.googleapis.com https://api.razorpay.com",
                      supabaseOrigin,
                      supabaseWsOrigin
                    ].filter(Boolean).join(" "),
                    "object-src 'none'",
                    "base-uri 'self'",
                    "form-action 'self'",
                    "frame-ancestors 'none'",
                    ...(shouldUpgrade ? ["upgrade-insecure-requests"] : [])
                  ].join("; ")
              }
            ]
          : [])
        ]
      }
    ];
  }
};

export default nextConfig;
