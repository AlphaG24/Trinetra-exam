"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AcademicYear } from "@/lib/types";
import { YEAR_OPTIONS } from "@/lib/seed";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (options: { client_id: string; callback: (response: { credential: string }) => void }) => void;
          renderButton: (element: HTMLElement, options: Record<string, string | number>) => void;
        };
      };
    };
  }
}

type UnifiedLoginProps = {
  nextPath?: string;
};

type Mode = "login" | "register";

function resolveAlertTone(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("invalid") ||
    normalized.includes("unauthorized") ||
    normalized.includes("unable") ||
    normalized.includes("required") ||
    normalized.includes("error")
    ? "alert-error"
    : "alert-success";
}

function getSafeNext(nextPath: string | undefined) {
  if (!nextPath) return undefined;
  const trimmed = nextPath.trim();
  if (!trimmed.startsWith("/")) return undefined;
  if (trimmed.startsWith("//")) return undefined;
  if (trimmed.includes("\\")) return undefined;
  return trimmed;
}

export function UnifiedLogin({ nextPath }: UnifiedLoginProps) {
  const safeNext = useMemo(() => getSafeNext(nextPath), [nextPath]);
  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";

  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [registerForm, setRegisterForm] = useState<{
    name: string;
    email: string;
    password: string;
    year: AcademicYear | "";
    role: "student" | "contributor";
    referredByCode: string;
  }>({
    name: "",
    email: "",
    password: "",
    year: "",
    role: "student",
    referredByCode: ""
  });

  const loginGoogleButtonRef = useRef<HTMLDivElement | null>(null);
  const registerGoogleButtonRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!googleClientId || typeof window === "undefined") {
      return;
    }

    const existing = document.getElementById("google-identity-script");
    if (existing) {
      setGoogleReady(Boolean(window.google?.accounts?.id));
      return;
    }

    const script = document.createElement("script");
    script.id = "google-identity-script";
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => setGoogleReady(Boolean(window.google?.accounts?.id));
    script.onerror = () => setGoogleReady(false);
    document.head.appendChild(script);
  }, [googleClientId]);

  useEffect(() => {
    if (!googleReady || !googleClientId || !window.google?.accounts?.id) {
      return;
    }

    const target = mode === "register" ? registerGoogleButtonRef.current : loginGoogleButtonRef.current;
    if (!target) {
      return;
    }

    target.innerHTML = "";
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: (response) => {
        void handleGoogleLogin(response.credential);
      }
    });
    window.google.accounts.id.renderButton(target, {
      theme: "outline",
      size: "large",
      width: 320,
      text: "continue_with"
    });
  }, [googleReady, googleClientId, mode, registerForm.year, registerForm.role, registerForm.referredByCode]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);

    try {
      const response = await fetch("/api/auth/unified-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: loginForm.email,
          password: loginForm.password,
          next: safeNext
        })
      });
      const payload = (await response.json()) as { error?: string; redirectTo?: string };
      if (!response.ok) {
        setStatus(payload.error ?? "Unable to sign in.");
        return;
      }
      window.location.href = payload.redirectTo ?? "/student";
    } catch {
      setStatus("Unable to sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus(null);

    if (!registerForm.year) {
      setStatus("Year is required.");
      setBusy(false);
      return;
    }

    try {
      const response = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: registerForm.name,
          email: registerForm.email,
          password: registerForm.password,
          year: registerForm.year,
          role: registerForm.role,
          referredByCode: registerForm.referredByCode || undefined
        })
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setStatus(payload.error ?? "Unable to create account.");
        return;
      }

      window.location.href = safeNext && !safeNext.startsWith("/admin") ? safeNext : "/student";
    } catch {
      setStatus("Unable to create account. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogleLogin(idToken: string) {
    setGoogleBusy(true);
    setStatus(null);

    try {
      const response = await fetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idToken,
          year: registerForm.year || undefined,
          role: registerForm.role,
          referredByCode: registerForm.referredByCode || undefined
        })
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setStatus(payload.error ?? "Google sign-in failed.");
        return;
      }
      window.location.href = safeNext && !safeNext.startsWith("/admin") ? safeNext : "/student";
    } catch {
      setStatus("Google sign-in failed. Please try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  return (
    <section className="section-grid motion-rise motion-delay-1">
      <article className="panel narrow-panel auth-card auth-card-student">
        <div className="panel-heading">
          <div>
            <h2>{mode === "login" ? "Sign In" : "Create Account"}</h2>
            <p>
              <strong>Year is mandatory</strong> so you only see tests that match your level.
            </p>
          </div>
        </div>

        <div className="toggle-row">
          <button
            className={mode === "login" ? "secondary-button" : "ghost-button"}
            type="button"
            onClick={() => setMode("login")}
          >
            Login
          </button>
          <button
            className={mode === "register" ? "secondary-button" : "ghost-button"}
            type="button"
            onClick={() => setMode("register")}
          >
            Register
          </button>
        </div>

        {mode === "login" ? (
          <form className="stack-form" onSubmit={handleLogin}>
            <label>
              Email
              <input
                value={loginForm.email}
                onChange={(event) => setLoginForm((current) => ({ ...current, email: event.target.value }))}
                type="email"
                autoComplete="email"
                required
              />
            </label>
            <label>
              Password
              <input
                value={loginForm.password}
                onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
                type="password"
                autoComplete="current-password"
                required
              />
            </label>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? "Signing in..." : "Sign In"}
            </button>
          </form>
        ) : (
          <form className="stack-form" onSubmit={handleRegister}>
            <label>
              Name
              <input
                value={registerForm.name}
                onChange={(event) => setRegisterForm((current) => ({ ...current, name: event.target.value }))}
                autoComplete="name"
                required
              />
            </label>
            <label>
              Email
              <input
                value={registerForm.email}
                onChange={(event) => setRegisterForm((current) => ({ ...current, email: event.target.value }))}
                type="email"
                autoComplete="email"
                required
              />
            </label>
            <label>
              Password
              <input
                value={registerForm.password}
                onChange={(event) => setRegisterForm((current) => ({ ...current, password: event.target.value }))}
                type="password"
                autoComplete="new-password"
                required
              />
            </label>
            <label>
              Year
              <select
                value={registerForm.year}
                onChange={(event) => setRegisterForm((current) => ({ ...current, year: event.target.value as AcademicYear | "" }))}
                required
              >
                <option value="">Select year</option>
                {YEAR_OPTIONS.map((year) => (
                  <option key={year} value={year}>
                    {year}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Account Type
              <select
                value={registerForm.role}
                onChange={(event) => setRegisterForm((current) => ({ ...current, role: event.target.value as "student" | "contributor" }))}
              >
                <option value="student">Student</option>
                <option value="contributor">Contributor</option>
              </select>
            </label>
            <label>
              Referral Code (Optional)
              <input
                value={registerForm.referredByCode}
                onChange={(event) => setRegisterForm((current) => ({ ...current, referredByCode: event.target.value.toUpperCase() }))}
              />
            </label>
            <button className="primary-button" type="submit" disabled={busy}>
              {busy ? "Creating..." : "Create Account"}
            </button>
          </form>
        )}

        {status ? <div className={`alert-banner ${resolveAlertTone(status)}`}>{status}</div> : null}

        {googleClientId ? (
          <div className="feature-card compact-stack">
            <strong>Continue with Google</strong>
            <div ref={mode === "register" ? registerGoogleButtonRef : loginGoogleButtonRef} />
            {googleBusy ? <p className="status-text">Verifying Google account...</p> : null}
            {mode === "register" && !registerForm.year ? (
              <p className="muted">Tip: Select your year first so your account is created correctly.</p>
            ) : null}
          </div>
        ) : null}
      </article>
    </section>
  );
}

