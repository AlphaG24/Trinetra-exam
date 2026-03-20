export const ADMIN_SESSION_COOKIE = "trinetra_admin_session";
export const USER_SESSION_COOKIE = "trinetra_user_session";
export const EXAM_SESSION_COOKIE = "trinetra_exam_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export const baseCookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: SESSION_MAX_AGE_SECONDS
};
