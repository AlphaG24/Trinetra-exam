export const ADMIN_SESSION_COOKIE = "trinetra_admin_session";
export const USER_SESSION_COOKIE = "trinetra_user_session";
export const EXAM_SESSION_COOKIE = "trinetra_exam_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "";
const shouldSecureCookie =
  process.env.FORCE_HTTPS === "true" ||
  siteUrl.startsWith("https://") ||
  (process.env.NODE_ENV === "production" && siteUrl === "");

export const baseCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: shouldSecureCookie,
  maxAge: SESSION_MAX_AGE_SECONDS
};
