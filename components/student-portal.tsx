"use client";

import { useEffect, useRef, useState } from "react";
import type {
  AcademicYear,
  AttemptAnswer,
  AttemptRecord,
  CatalogSeriesView,
  CreateContributorListingPayload,
  Question,
  Test,
  User,
  ValidityPlan
} from "@/lib/types";
import { DEFAULT_VALIDITY_PLANS, YEAR_OPTIONS } from "@/lib/seed";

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

type StudentPortalProps = {
  subjects: string[];
};

type ExamSession = {
  test: Test;
  currentQuestionIndex: number;
  remainingSeconds: number;
  startedAt: string;
  answers: Record<string, AttemptAnswer>;
  questionState: Record<string, { visited: boolean; markedForReview: boolean }>;
};

type ReferralSummary = {
  referralCode: string;
  walletBalance: number;
  ledger: Array<{ id: string; amount: number; referredUser: string; createdAt: string }>;
};

const MAX_EXAM_VIOLATIONS = 2;

type AuthMode = "login" | "register";

type ContributorForm = {
  title: string;
  subject: string;
  description: string;
  headline: string;
  revenueSharePercent: number;
  testIds: string[];
  tags: string;
  pricePlans: ValidityPlan[];
};

function buildContributorForm(subjects: string[]): ContributorForm {
  return {
    title: "",
    subject: subjects[0] ?? "",
    description: "",
    headline: "",
    revenueSharePercent: 60,
    testIds: [],
    tags: "",
    pricePlans: DEFAULT_VALIDITY_PLANS.map((plan) => ({ ...plan }))
  };
}

export function StudentPortal({ subjects }: StudentPortalProps) {
  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [user, setUser] = useState<User | null>(null);
  const [launchExamId, setLaunchExamId] = useState<string | null>(null);
  const [isExamWindow, setIsExamWindow] = useState(false);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [registerForm, setRegisterForm] = useState<{ name: string; email: string; password: string; year: AcademicYear | ""; role: "student" | "contributor"; referredByCode: string; }>({
    name: "",
    email: "",
    password: "",
    year: "",
    role: "student",
    referredByCode: ""
  });
  const [subjectFilter, setSubjectFilter] = useState("");
  const [search, setSearch] = useState("");
  const [catalog, setCatalog] = useState<CatalogSeriesView[]>([]);
  const [eligibleTests, setEligibleTests] = useState<Test[]>([]);
  const [referrals, setReferrals] = useState<ReferralSummary | null>(null);
  const [attempts, setAttempts] = useState<AttemptRecord[]>([]);
  const [selectedPlans, setSelectedPlans] = useState<Record<string, string>>({});
  const [couponCodes, setCouponCodes] = useState<Record<string, string>>({});
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [contributorForm, setContributorForm] = useState<ContributorForm>(() => buildContributorForm(subjects));
  const [exam, setExam] = useState<ExamSession | null>(null);
  const [pendingExamStart, setPendingExamStart] = useState<Test | null>(null);
  const [result, setResult] = useState<AttemptRecord | null>(null);
  const [loadingSession, setLoadingSession] = useState(true);
  const [loadingStorefront, setLoadingStorefront] = useState(false);
  const [loadingAttempts, setLoadingAttempts] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [calculator, setCalculator] = useState("0");
  const [examViolations, setExamViolations] = useState(0);
  const [fullscreenReady, setFullscreenReady] = useState(false);
  const timerTriggeredRef = useRef(false);
  const submittedRef = useRef(false);
  const loginGoogleButtonRef = useRef<HTMLDivElement | null>(null);
  const registerGoogleButtonRef = useRef<HTMLDivElement | null>(null);

  async function requestSecureFullscreen() {
    if (typeof document === "undefined") {
      return false;
    }
    if (isFullscreenActive()) {
      setFullscreenReady(true);
      return true;
    }
    try {
      await document.documentElement.requestFullscreen();
      setFullscreenReady(true);
      setStatus("Secure fullscreen mode enabled.");
      return true;
    } catch {
      setFullscreenReady(false);
      setStatus("Fullscreen permission is required before the exam can begin.");
      return false;
    }
  }

  function registerExamViolation(message: string) {
    setExamViolations((current) => {
      const next = current + 1;
      setStatus(`${message} Violation ${next}/${MAX_EXAM_VIOLATIONS}.`);
      if (next >= MAX_EXAM_VIOLATIONS && exam && !submittedRef.current) {
        submittedRef.current = true;
        announceAttemptSync();
        void submitExam(resolveSecureExitMode(exam.test.submissionPolicy), { skipState: true, closeWindowAfter: true, keepalive: true });
      }
      return next;
    });
  }

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const params = new URLSearchParams(window.location.search);
    const examId = params.get("exam");
    setLaunchExamId(examId);
    setIsExamWindow(Boolean(examId));
  }, []);

  useEffect(() => {
    let ignore = false;

    async function bootstrap() {
      const response = await fetch("/api/auth/me", { credentials: "include" });
      const payload = (await response.json()) as { user: User | null };
      if (!ignore) {
        setUser(payload.user);
        setLoadingSession(false);
      }
    }

    void bootstrap();
    return () => {
      ignore = true;
    };
  }, []);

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
    script.onload = () => setGoogleReady(true);
    document.body.appendChild(script);
  }, [googleClientId]);

  useEffect(() => {
    if (!googleReady || !googleClientId || !window.google?.accounts?.id) {
      return;
    }

    const handleCredential = (response: { credential: string }) => {
      void handleGoogleSignIn(response.credential);
    };

    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: handleCredential
    });

    const buttonTargets = [loginGoogleButtonRef.current, registerGoogleButtonRef.current].filter((value): value is HTMLDivElement => Boolean(value));
    for (const target of buttonTargets) {
      target.innerHTML = "";
      window.google.accounts.id.renderButton(target, {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "continue_with",
        width: 320
      });
    }
  }, [googleReady, googleClientId, authMode, registerForm.year, registerForm.role]);

  useEffect(() => {
    if (!user) {
      setCatalog([]);
      setEligibleTests([]);
      setAttempts([]);
      setReferrals(null);
      return;
    }

    let ignore = false;

    async function loadStorefront() {
      setLoadingStorefront(true);
      const params = new URLSearchParams();
      if (subjectFilter) {
        params.set("subject", subjectFilter);
      }
      if (search.trim()) {
        params.set("search", search.trim());
      }

      const response = await fetch(`/api/storefront?${params.toString()}`, { credentials: "include" });
      const payload = (await response.json()) as { catalog: CatalogSeriesView[]; eligibleTests: Test[]; error?: string };
      if (!ignore) {
        if (response.ok) {
          setCatalog(payload.catalog);
          setEligibleTests(payload.eligibleTests);
          setSelectedPlans((current) => {
            const next = { ...current };
            for (const series of payload.catalog) {
              if (!next[series.id] && series.pricePlans[0]) {
                next[series.id] = series.pricePlans[0].id;
              }
            }
            return next;
          });
        } else {
          setStatus(payload.error ?? "Unable to load storefront.");
        }
        setLoadingStorefront(false);
      }
    }

    async function loadAttemptsAndReferrals() {
      setLoadingAttempts(true);
      const [attemptResponse, referralResponse] = await Promise.all([
        fetch(`/api/attempts${subjectFilter ? `?subject=${encodeURIComponent(subjectFilter)}` : ""}`, { credentials: "include" }),
        fetch("/api/referrals", { credentials: "include" })
      ]);

      const attemptPayload = (await attemptResponse.json()) as { attempts?: AttemptRecord[] };
      const referralPayload = (await referralResponse.json()) as ReferralSummary & { error?: string };
      if (!ignore) {
        if (attemptResponse.ok && attemptPayload.attempts) {
          setAttempts(attemptPayload.attempts);
        }
        if (referralResponse.ok) {
          setReferrals(referralPayload);
        }
        setLoadingAttempts(false);
      }
    }

    void loadStorefront();
    void loadAttemptsAndReferrals();
    return () => {
      ignore = true;
    };
  }, [user, subjectFilter, search]);

  useEffect(() => {
    if (typeof window === "undefined" || isExamWindow) {
      return;
    }

    const handleAttemptSync = (event: StorageEvent) => {
      if (event.key !== "trinetra_attempt_updated") {
        return;
      }
      window.location.reload();
    };

    window.addEventListener("storage", handleAttemptSync);
    return () => window.removeEventListener("storage", handleAttemptSync);
  }, [isExamWindow]);

  useEffect(() => {
    if (!exam) {
      timerTriggeredRef.current = false;
      submittedRef.current = false;
      setExamViolations(0);
      setFullscreenReady(false);
      return;
    }

    const interval = window.setInterval(() => {
      setExam((current) => current ? { ...current, remainingSeconds: Math.max(0, current.remainingSeconds - 1) } : current);
    }, 1000);

    return () => window.clearInterval(interval);
  }, [exam?.test.id]);

  useEffect(() => {
    if (!exam || submitting || timerTriggeredRef.current || exam.remainingSeconds !== 0) {
      return;
    }

    if (exam.test.submissionPolicy === "manual") {
      timerTriggeredRef.current = true;
      setStatus("Time is over. This test requires manual final submission, so editing is now locked.");
      return;
    }

    timerTriggeredRef.current = true;
    void submitExam("auto");
  }, [exam, submitting]);

  useEffect(() => {
    if (!exam) {
      return;
    }

    const preventAndWarn = (event: Event) => {
      event.preventDefault();
      registerExamViolation("Copy, paste, selection, or drag action blocked during the exam.");
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      const blocked =
        event.key === "F12" ||
        (event.ctrlKey && event.shiftKey && ["I", "J", "C"].includes(event.key.toUpperCase())) ||
        (event.ctrlKey && ["U", "S", "P", "A", "C", "V", "X"].includes(event.key.toUpperCase()));
      if (blocked) {
        event.preventDefault();
        registerExamViolation("Restricted browser action blocked during the exam.");
      }
    };
    const handleVisibilityChange = () => {
      if (document.hidden) {
        setStatus("Exam tab change detected. Please stay on the test window.");
      }
    };

    document.addEventListener("contextmenu", preventAndWarn);
    document.addEventListener("copy", preventAndWarn);
    document.addEventListener("cut", preventAndWarn);
    document.addEventListener("paste", preventAndWarn);
    document.addEventListener("selectstart", preventAndWarn);
    document.addEventListener("dragstart", preventAndWarn);
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("contextmenu", preventAndWarn);
      document.removeEventListener("copy", preventAndWarn);
      document.removeEventListener("cut", preventAndWarn);
      document.removeEventListener("paste", preventAndWarn);
      document.removeEventListener("selectstart", preventAndWarn);
      document.removeEventListener("dragstart", preventAndWarn);
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [exam]);

  useEffect(() => {
    if (!isExamWindow || !launchExamId || exam || !user) {
      return;
    }

    const allAccessibleTests = catalog.flatMap((series) => series.tests);
    const matchedTest = allAccessibleTests.find((test) => test.id === launchExamId);
    if (!matchedTest) {
      return;
    }

    setPendingExamStart(matchedTest);
  }, [catalog, exam, isExamWindow, launchExamId, user]);

  useEffect(() => {
    if (!exam || !user) {
      return;
    }

    const sendHeartbeat = () =>
      fetch("/api/exam-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testId: exam.test.id, startedAt: exam.startedAt })
      });

    void sendHeartbeat();
    const interval = window.setInterval(() => {
      void sendHeartbeat();
    }, 15000);

    return () => window.clearInterval(interval);
  }, [exam, user]);

  useEffect(() => {
    if (!isExamWindow || !exam || !user) {
      return;
    }

    const baselineWidth = window.outerWidth;
    const baselineHeight = window.outerHeight;

    try {
      window.focus();
      window.moveTo(0, 0);
      window.resizeTo(window.screen.availWidth, window.screen.availHeight);
    } catch {
      // Browser may block move/resize calls.
    }

    const handleVisibilityChange = () => {
      if (!document.hidden || submittedRef.current) {
        return;
      }
      submittedRef.current = true;
      setStatus("Exam window was hidden. Submitting your paper automatically.");
      void submitExam(resolveSecureExitMode(exam.test.submissionPolicy), { skipState: true, closeWindowAfter: true, keepalive: true });
    };

    const handlePageExit = () => {
      if (submittedRef.current) {
        return;
      }
      submittedRef.current = true;
      announceAttemptSync();
      submitAttemptKeepalive(exam, user, resolveSecureExitMode(exam.test.submissionPolicy));
    };

    const handleWindowBlur = () => {
      if (submittedRef.current) {
        return;
      }
      submittedRef.current = true;
      setStatus("Exam window lost focus. Submitting your paper automatically.");
      announceAttemptSync();
      void submitExam(resolveSecureExitMode(exam.test.submissionPolicy), { skipState: true, closeWindowAfter: true, keepalive: true });
    };

    const handleWindowResize = () => {
      const widthDelta = Math.abs(window.outerWidth - baselineWidth);
      const heightDelta = Math.abs(window.outerHeight - baselineHeight);
      if (submittedRef.current || (widthDelta < 120 && heightDelta < 120)) {
        return;
      }
      submittedRef.current = true;
      setStatus("Exam window size changed. Submitting your paper automatically.");
      announceAttemptSync();
      void submitExam(resolveSecureExitMode(exam.test.submissionPolicy), { skipState: true, closeWindowAfter: true, keepalive: true });
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageExit);
    window.addEventListener("beforeunload", handlePageExit);
    window.addEventListener("blur", handleWindowBlur);
    window.addEventListener("resize", handleWindowResize);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageExit);
      window.removeEventListener("beforeunload", handlePageExit);
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("resize", handleWindowResize);
    };
  }, [exam, isExamWindow, user]);

  useEffect(() => {
    if (!isExamWindow) {
      return;
    }

    const handleFullscreenChange = () => {
      const active = isFullscreenActive();
      setFullscreenReady(active);
      if (exam && !active && !submittedRef.current) {
        registerExamViolation("Fullscreen mode was exited.");
      }
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
  }, [exam, isExamWindow]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setStatus(null);

    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(loginForm)
    });
    const payload = (await response.json()) as { user?: User; error?: string };
    setAuthBusy(false);

    if (!response.ok || !payload.user) {
      setStatus(payload.error ?? "Unable to sign in.");
      return;
    }

    setUser(payload.user);
    setResult(null);
    setLoginForm({ email: "", password: "" });
    setStatus(`Logged in as ${payload.user.name}.`);
  }

  async function handleRegister(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthBusy(true);
    setStatus(null);

    const response = await fetch("/api/auth/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(registerForm)
    });
    const payload = (await response.json()) as { user?: User; error?: string };
    setAuthBusy(false);

    if (!response.ok || !payload.user) {
      setStatus(payload.error ?? "Unable to register.");
      return;
    }

    setUser(payload.user);
    setResult(null);
    setRegisterForm({
      name: "",
      email: "",
      password: "",
      year: "",
      role: "student",
      referredByCode: ""
    });
    setStatus(`Account created for ${payload.user.name}.`);
  }

  async function handleGoogleSignIn(idToken: string) {
    setGoogleBusy(true);
    setStatus(null);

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
    const payload = (await response.json()) as { user?: User; error?: string };
    setGoogleBusy(false);

    if (!response.ok || !payload.user) {
      setStatus(payload.error ?? "Unable to continue with Google.");
      return;
    }

    setUser(payload.user);
    setResult(null);
    setStatus(`Logged in as ${payload.user.name}.`);
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setExam(null);
    setResult(null);
    setStatus("Signed out.");
  }

  async function purchaseSeries(seriesId: string) {
    const planId = selectedPlans[seriesId];
    if (!planId) {
      setStatus("Select a validity plan first.");
      return;
    }

    setStatus(null);
    const response = await fetch("/api/purchases", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ seriesId, planId, couponCode: couponCodes[seriesId]?.trim() || undefined })
    });
    const payload = (await response.json()) as { catalog?: CatalogSeriesView[]; error?: string; enrollment?: { validUntil: string } };

    if (!response.ok || !payload.catalog) {
      setStatus(payload.error ?? "Unable to purchase the series.");
      return;
    }

    setCatalog(payload.catalog);
    const referralResponse = await fetch("/api/referrals", { credentials: "include" });
    if (referralResponse.ok) {
      const referralPayload = (await referralResponse.json()) as ReferralSummary;
      setReferrals(referralPayload);
    }
    setStatus(payload.enrollment ? `Access activated until ${formatDateTime(payload.enrollment.validUntil)}. Wallet credit was applied automatically if available.` : "Series purchased successfully.");
  }

  async function submitContributorListing(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (user?.role !== "contributor") {
      return;
    }

    const payload: CreateContributorListingPayload = {
      title: contributorForm.title,
      subject: contributorForm.subject,
      description: contributorForm.description,
      headline: contributorForm.headline,
      revenueSharePercent: contributorForm.revenueSharePercent,
      testIds: contributorForm.testIds,
      pricePlans: contributorForm.pricePlans,
      tags: contributorForm.tags.split(",").map((item) => item.trim()).filter(Boolean)
    };

    const response = await fetch("/api/contributor/listings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const result = (await response.json()) as { error?: string };
    if (!response.ok) {
      setStatus(result.error ?? "Unable to submit contributor listing.");
      return;
    }

    setContributorForm(buildContributorForm(subjects));
    setStatus("Contributor listing submitted successfully for review.");
  }

  function startAttempt(test: Test, openInWindow = true) {
    if (test.questions.length === 0) {
      setStatus("This test is being prepared right now. Please try another available test.");
      return;
    }

    if (openInWindow && typeof window !== "undefined" && !isExamWindow) {
      const examUrl = `/student?exam=${encodeURIComponent(test.id)}`;
      const popup = window.open(examUrl, "_blank", "popup=yes,width=1480,height=960,resizable=no,scrollbars=no,toolbar=no,menubar=no,location=no,status=no");
      if (!popup) {
        setStatus("Popup was blocked. Please allow popups for this site to start the secure exam window.");
        return;
      }
      try {
        popup.moveTo(0, 0);
        popup.resizeTo(window.screen.availWidth, window.screen.availHeight);
      } catch {
        // Browser may block move/resize calls.
      }
      popup.focus();
      setStatus(`Opened ${test.title} in a secure exam window.`);
      return;
    }

    setResult(null);
    setStatus(null);
    timerTriggeredRef.current = false;
    submittedRef.current = false;
    setExam({
      test,
      currentQuestionIndex: 0,
      remainingSeconds: test.durationMinutes * 60,
      startedAt: new Date().toISOString(),
      answers: {},
      questionState: Object.fromEntries(test.questions.map((question, index) => [question.id, { visited: index === 0, markedForReview: false }]))
    });
  }

  function updateCurrentResponse(nextValue: AttemptAnswer | undefined) {
    setExam((current) => {
      if (!current) {
        return current;
      }
      if (current.remainingSeconds === 0 && current.test.submissionPolicy === "manual") {
        return current;
      }
      const question = current.test.questions[current.currentQuestionIndex];
      const answers = { ...current.answers };
      if (nextValue === undefined || (Array.isArray(nextValue) && nextValue.length === 0) || String(nextValue).trim() === "") {
        delete answers[question.id];
      } else {
        answers[question.id] = nextValue;
      }
      return { ...current, answers };
    });
  }

  function moveQuestion(delta: number, markForReview = false) {
    setExam((current) => {
      if (!current) {
        return current;
      }
      if (current.remainingSeconds === 0 && current.test.submissionPolicy === "manual") {
        return current;
      }
      const currentQuestion = current.test.questions[current.currentQuestionIndex];
      const nextIndex = Math.max(0, Math.min(current.test.questions.length - 1, current.currentQuestionIndex + delta));
      const nextQuestion = current.test.questions[nextIndex];
      return {
        ...current,
        currentQuestionIndex: nextIndex,
        questionState: {
          ...current.questionState,
          [currentQuestion.id]: { ...current.questionState[currentQuestion.id], markedForReview: markForReview },
          [nextQuestion.id]: { ...current.questionState[nextQuestion.id], visited: true }
        }
      };
    });
  }

  function jumpToQuestion(index: number) {
    setExam((current) => {
      if (!current) {
        return current;
      }
      if (current.remainingSeconds === 0 && current.test.submissionPolicy === "manual") {
        return current;
      }
      const bounded = Math.max(0, Math.min(current.test.questions.length - 1, index));
      const question = current.test.questions[bounded];
      return {
        ...current,
        currentQuestionIndex: bounded,
        questionState: {
          ...current.questionState,
          [question.id]: { ...current.questionState[question.id], visited: true }
        }
      };
    });
  }

  function clearResponse() {
    setExam((current) => {
      if (!current) {
        return current;
      }
      if (current.remainingSeconds === 0 && current.test.submissionPolicy === "manual") {
        return current;
      }
      const question = current.test.questions[current.currentQuestionIndex];
      const answers = { ...current.answers };
      delete answers[question.id];
      return {
        ...current,
        answers,
        questionState: {
          ...current.questionState,
          [question.id]: { ...current.questionState[question.id], markedForReview: false }
        }
      };
    });
  }

  async function submitExam(
    mode: "manual" | "auto",
    options: { skipState?: boolean; closeWindowAfter?: boolean; keepalive?: boolean } = {}
  ) {
    if (!exam || !user) {
      return;
    }

    submittedRef.current = true;
    if (!options.skipState) {
      setSubmitting(true);
    }
    const response = await fetch("/api/attempts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(buildAttemptPayload(exam, user, mode)),
      keepalive: options.keepalive
    });

    const payload = (await response.json()) as { attempt?: AttemptRecord; error?: string };
    if (!options.skipState) {
      setSubmitting(false);
    }

    if (!response.ok || !payload.attempt) {
      submittedRef.current = false;
      if (!options.skipState) {
        setStatus(payload.error ?? "Unable to submit the test.");
      }
      return;
    }

    if (!options.skipState) {
      setResult(payload.attempt);
      setExam(null);
      setStatus(mode === "auto" ? "Timer finished. Test submitted automatically." : "Test submitted successfully.");
    }
    announceAttemptSync();

    const historyResponse = await fetch(`/api/attempts${subjectFilter ? `?subject=${encodeURIComponent(subjectFilter)}` : ""}`);
    const historyPayload = (await historyResponse.json()) as { attempts: AttemptRecord[] };
    setAttempts(historyPayload.attempts);

    void fetch(`/api/exam-session?testId=${encodeURIComponent(exam.test.id)}`, { method: "DELETE" });

    if (options.closeWindowAfter && typeof window !== "undefined") {
      window.close();
    }
  }

  const ownedSeries = catalog.filter((series) => series.hasAccess);
  const currentQuestion = exam ? exam.test.questions[exam.currentQuestionIndex] : null;
  const currentResponse = currentQuestion && exam ? exam.answers[currentQuestion.id] : undefined;
  const examLocked = Boolean(exam && exam.remainingSeconds === 0 && exam.test.submissionPolicy === "manual");
  const examSection = exam && currentQuestion ? <section className="exam-shell motion-rise motion-delay-2"><div className="exam-header"><div><p className="eyebrow">Live Exam</p><h2>{exam.test.title}</h2><p className="muted">{exam.test.subject} | {exam.test.questions.length} questions | {sumMarks(exam.test)} marks</p></div><div className="exam-status-strip"><div className="timer-card"><span>Time Left</span><strong>{formatDuration(exam.remainingSeconds)}</strong><p className="muted">Submission: {exam.test.submissionPolicy}</p></div><div className={`violation-card ${examViolations > 0 ? "warning" : ""}`}><span>Security Violations</span><strong>{examViolations} / {MAX_EXAM_VIOLATIONS}</strong><p className="muted">{fullscreenReady ? "Fullscreen active" : "Fullscreen required"}</p></div></div></div><div className="exam-layout"><aside className="panel palette-panel"><div className="panel-heading compact-heading"><h3>Question Palette</h3></div><div className="palette-grid">{exam.test.questions.map((question, index) => { const state = exam.questionState[question.id]; const answered = isAnswered(exam.answers[question.id]); let className = ""; if (state.markedForReview && answered) { className = "review-answered"; } else if (state.markedForReview) { className = "review"; } else if (answered) { className = "answered"; } else if (state.visited) { className = "seen"; } if (index === exam.currentQuestionIndex) { className = `${className} current`.trim(); } return <button className={`palette-button ${className}`} key={question.id} type="button" onClick={() => jumpToQuestion(index)} disabled={examLocked}>{index + 1}</button>; })}</div><div className="legend"><span><i className="legend-box current-box" /> Current</span><span><i className="legend-box answered-box" /> Answered</span><span><i className="legend-box review-box" /> Marked</span><span><i className="legend-box review-answered-box" /> Review + Answered</span><span><i className="legend-box seen-box" /> Seen</span></div><div className="panel-heading compact-heading calculator-heading"><h3>Scientific Calculator</h3></div><Calculator value={calculator} onChange={setCalculator} /></aside><section className="panel exam-panel"><div className="exam-watermark">{user?.email} | {user?.name}</div><div className="question-meta"><span>Question {exam.currentQuestionIndex + 1} of {exam.test.questions.length}</span><span className="badge">{currentQuestion.type}</span><span className="badge subtle-badge">{currentQuestion.topic}</span><span className="badge subtle-badge">{currentQuestion.marks} marks{currentQuestion.negativeMarks ? ` | -${currentQuestion.negativeMarks}` : ""}</span></div>{examLocked ? <div className="feature-card"><strong>Time expired.</strong><p>Your answers are locked. Use final submit to complete your paper.</p></div> : null}<div className="question-prompt">{currentQuestion.prompt}</div><div className="response-form"><QuestionInput question={currentQuestion} response={currentResponse} onChange={updateCurrentResponse} disabled={examLocked} /></div><div className="exam-actions"><button className="ghost-button" type="button" onClick={() => moveQuestion(-1)} disabled={examLocked}>Previous</button><button className="ghost-button" type="button" onClick={clearResponse} disabled={examLocked}>Clear Response</button><button className="secondary-button" type="button" onClick={() => moveQuestion(1, true)} disabled={examLocked}>Mark for Review &amp; Next</button><button className="primary-button" type="button" onClick={() => moveQuestion(1, false)} disabled={examLocked}>Save &amp; Next</button></div><div className="submit-row">{exam.test.submissionPolicy !== "automatic" ? <button className="danger-button" type="button" onClick={() => void submitExam("manual")} disabled={submitting}>{submitting ? "Submitting..." : examLocked ? "Final Submit" : "Submit Test"}</button> : <div className="feature-card compact-stack"><strong>Automatic submission enabled.</strong><p>You can answer until the timer ends. The paper will submit automatically at timeout.</p></div>}<p className="muted">{exam.test.submissionPolicy === "both" ? "Manual submit is available and auto-submit will happen at timeout." : exam.test.submissionPolicy === "automatic" ? "This paper submits automatically when the timer reaches zero." : "This paper locks at timeout and waits for final manual confirmation."}</p></div></section></div></section> : null;
  const resultSection = result ? <section className="page-stack"><section className="section-grid result-grid"><article className="panel"><div className="panel-heading compact-heading"><h2>Result Summary</h2><p>{result.studentName} | {result.subject} | {result.year} | {formatDateTime(result.completedAt)}</p></div><div className="stats-grid"><div className="mini-stat"><strong>{formatNumber(result.score)} / {result.totalMarks}</strong><span>Score</span></div><div className="mini-stat"><strong>{result.correctCount}</strong><span>Correct</span></div><div className="mini-stat"><strong>{result.answeredCount}</strong><span>Answered</span></div><div className="mini-stat"><strong>{formatDuration(result.timeSpentSeconds)}</strong><span>Time Spent</span></div></div></article><article className="panel"><div className="panel-heading compact-heading"><h3>AI Topic Analysis</h3><p>Weak topics are derived from the submitted answers and test metadata.</p></div><div className="list-stack">{result.aiAnalysis.map((entry) => <div className="analysis-card" key={`${result.attemptId}-${entry.topic}`}><strong>{entry.topic}</strong><p>{entry.summary}</p><p>{entry.recommendation}</p></div>)}</div></article></section><section className="panel motion-rise motion-delay-3"><div className="panel-heading compact-heading"><h3>Question Review</h3><p>Every response is checked using the configured GATE-style marking scheme.</p></div><div className="list-stack">{result.questionBreakdown.map((item) => <div className="review-card" key={`${result.attemptId}-${item.questionId}`}><strong>Q{item.questionNumber} | {item.topic} | {item.type}</strong><p>{item.prompt}</p><p className={`review-status status-${item.status}`}>{item.status.toUpperCase()} | Marks {item.marksAwarded >= 0 ? "+" : ""}{formatNumber(item.marksAwarded)}</p><p>Your response: {formatResponse(item.response)}</p><p>Correct answer: {formatResponse(item.correctAnswer)}</p></div>)}</div></section></section> : null;

  if (loadingSession) {
    return <section className="panel motion-rise motion-delay-2"><p>Checking student session...</p></section>;
  }

  if (!user) {
    return (
      <section className="section-grid auth-split motion-rise motion-delay-2">
        <article className="panel auth-card auth-card-student">
          <div className="panel-heading compact-heading"><h2>Student Login</h2><p>Access is tied to your <strong>real email account</strong> and <strong>year profile</strong>. Use the same email for every attempt.</p></div>
          <form className="stack-form" onSubmit={handleLogin}>
            <label>Email<input value={loginForm.email} onChange={(event) => setLoginForm((current) => ({ ...current, email: event.target.value }))} type="email" required /></label>
            <label>Password<input value={loginForm.password} onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))} type="password" required /></label>
            <button className="primary-button" type="submit" disabled={authBusy}>{authBusy ? "Please wait..." : "Login"}</button>
          </form>
          {googleClientId ? <div className="feature-card compact-stack"><div ref={loginGoogleButtonRef} />{googleBusy ? <p>Verifying Google account...</p> : null}</div> : null}
        </article>

        <article className="panel auth-card auth-card-contributor">
          <div className="panel-heading compact-heading"><h2>{authMode === "register" ? "Create Account" : "Registration Info"}</h2><p><strong>Year is mandatory</strong> so the platform can unlock the correct tests for 1st year through passout students.</p></div>
          <div className="toggle-row"><button className={authMode === "login" ? "secondary-button" : "ghost-button"} type="button" onClick={() => setAuthMode("login")}>Login</button><button className={authMode === "register" ? "secondary-button" : "ghost-button"} type="button" onClick={() => setAuthMode("register")}>Register</button></div>
          {authMode === "register" ? <form className="stack-form" onSubmit={handleRegister}><label>Name<input value={registerForm.name} onChange={(event) => setRegisterForm((current) => ({ ...current, name: event.target.value }))} required /></label><label>Email<input value={registerForm.email} onChange={(event) => setRegisterForm((current) => ({ ...current, email: event.target.value }))} type="email" required /></label><label>Password<input value={registerForm.password} onChange={(event) => setRegisterForm((current) => ({ ...current, password: event.target.value }))} type="password" required /></label><label>Year<select value={registerForm.year} onChange={(event) => setRegisterForm((current) => ({ ...current, year: event.target.value as AcademicYear | "" }))} required><option value="">Select year</option>{YEAR_OPTIONS.map((year) => <option key={year} value={year}>{year}</option>)}</select></label><label>Account Type<select value={registerForm.role} onChange={(event) => setRegisterForm((current) => ({ ...current, role: event.target.value as "student" | "contributor" }))}><option value="student">Student</option><option value="contributor">Contributor</option></select></label><label>Referral Code (Optional)<input value={registerForm.referredByCode} onChange={(event) => setRegisterForm((current) => ({ ...current, referredByCode: event.target.value.toUpperCase() }))} /></label><button className="primary-button" type="submit" disabled={authBusy}>{authBusy ? "Please wait..." : "Register"}</button></form> : <div className="feature-card"><strong>Create your account</strong><p>Register with your year and email to unlock the right tests and keep all attempts under one profile.</p><p>You can also continue with Google if it is available below.</p></div>}
          {googleClientId && authMode === "register" ? <div className="feature-card compact-stack"><div ref={registerGoogleButtonRef} /></div> : null}
        </article>
        {status ? <div className={`alert-banner ${resolvePortalAlertTone(status)}`}>{status}</div> : null}
      </section>
    );
  }

  if (isExamWindow && !exam && !result) {
    if (pendingExamStart) {
      return (
        <section className="panel motion-rise motion-delay-2 exam-window-shell">
          <div className="panel-heading compact-heading">
            <h2>Enter Secure Exam Mode</h2>
            <p>{pendingExamStart.title} will start only after fullscreen mode is enabled.</p>
          </div>
          {status ? <div className={`alert-banner ${resolvePortalAlertTone(status)}`}>{status}</div> : null}
          <div className="feature-card compact-stack">
            <strong>Security rules</strong>
            <p>Changing tab, hiding the window, resizing the exam popup, or repeated blocked actions can submit the paper automatically.</p>
          </div>
          <div className="hero-actions">
            <button className="primary-button" type="button" onClick={async () => {
              const ready = await requestSecureFullscreen();
              if (!ready) {
                return;
              }
              setPendingExamStart(null);
              startAttempt(pendingExamStart, false);
            }}>
              Enter Fullscreen And Start
            </button>
          </div>
        </section>
      );
    }
    return (
      <section className="panel motion-rise motion-delay-2 exam-window-shell">
        <div className="panel-heading compact-heading">
          <h2>Secure Exam Window</h2>
          <p>{launchExamId ? "Preparing your paper..." : "No paper was selected for this window."}</p>
        </div>
        {status ? <div className={`alert-banner ${resolvePortalAlertTone(status)}`}>{status}</div> : null}
      </section>
    );
  }

  if (isExamWindow) {
    return (
      <div className="page-stack exam-window-shell">
        {status ? <div className={`alert-banner ${resolvePortalAlertTone(status)}`}>{status}</div> : null}
        {examSection}
        {resultSection}
      </div>
    );
  }

  return (
    <div className="page-stack">
      <section className="summary-strip motion-rise motion-delay-1">
        <article className="summary-tile"><span className="summary-label">Logged In As</span><strong>{user.name}</strong><p>{user.role} | {user.year ?? "Passout"} | {user.email}</p></article>
        <article className="summary-tile"><span className="summary-label">Owned Series</span><strong>{ownedSeries.length}</strong><p>Your access stays linked to your login email and selected validity period.</p></article>
        <article className="summary-tile"><span className="summary-label">Attempts Recorded</span><strong>{attempts.length}</strong><p>Time spent, answered questions, and scores are stored for later analysis.</p></article>
      </section>

      <section className="section-grid motion-rise motion-delay-1">
        <article className="panel panel-highlight student-hero-panel">
          <p className="eyebrow">Student Journey</p>
          <h2>Focused practice, real exam flow, and year-matched access in one place.</h2>
          <p className="lead">
            Your portal is now tied to your academic year, login identity, and purchase history. Every test attempt, score trend,
            and time-spent pattern is preserved so you and your teachers can review progress properly.
          </p>
          <div className="badge-row">
            <span className="chip">Year-wise tests</span>
            <span className="chip">AI analysis</span>
            <span className="chip">GATE scoring</span>
          </div>
        </article>
        <article className="panel student-guide-panel">
          <div className="panel-heading compact-heading">
            <h3>How To Use Trinetra</h3>
          </div>
          <div className="guide-list">
            <div className="guide-step"><strong>1</strong><div><span>Choose subject and series</span><p>Use search and subject filter to find the right test set quickly.</p></div></div>
            <div className="guide-step"><strong>2</strong><div><span>Unlock and attempt</span><p>Access is tied to your email and validity plan, then you can attempt any number of times.</p></div></div>
            <div className="guide-step"><strong>3</strong><div><span>Review and improve</span><p>After submission, check topic-wise weakness, answered count, and time spent.</p></div></div>
          </div>
          <div className="subject-pill-grid">
            {subjects.slice(0, 6).map((subject) => <span className="chip" key={`quick-${subject}`}>{subject}</span>)}
          </div>
        </article>
      </section>

      <section className="student-dashboard-layout motion-rise motion-delay-2">
        <aside className="student-sidebar">
          <article className="panel student-sticky-panel">
            <div className="panel-heading compact-heading"><div><h2>Account And Discovery</h2><p>Select a subject, search a series, and unlock tests matched to your registered year.</p></div><button className="ghost-button" type="button" onClick={handleLogout}>Logout</button></div>
            <div className="stack-form">
              <label>Subject Filter<select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}><option value="">All Subjects</option>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>
              <label>Search Series<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by subject, title, or tag" /></label>
            </div>
            <div className="feature-card compact-stack"><strong>Registered Year</strong><p>{user.year ?? "Passout"}</p><p>Only the tests published for your academic year, or for all years, will be shown after access is unlocked.</p></div>
            <div className="feature-card compact-stack"><strong>Your Referral Code</strong><p>{referrals?.referralCode ?? user.referralCode}</p><p>Share this code. When a new student registers with it, both accounts receive Rs 10 wallet credit for future purchases.</p></div>
            {status ? <div className={`alert-banner ${resolvePortalAlertTone(status)}`}>{status}</div> : null}
          </article>

          <article className="panel">
            <div className="panel-heading compact-heading"><h3>Referral And Earnings</h3><p>Referral wallet credit is auto-used on future purchases. Contributors also earn wallet balance from approved marketplace sales.</p></div>
            <div className="list-stack">{referrals ? <div className="feature-card"><strong>Wallet Balance: Rs {referrals.walletBalance}</strong><p>Referral code: {referrals.referralCode}</p><p>Each successful referral signup credits Rs 10 to both students.</p></div> : null}{referrals?.ledger.length ? referrals.ledger.map((entry) => <div className="list-item" key={entry.id}><strong>{entry.referredUser}</strong><p>Earned Rs {entry.amount} on {formatDateTime(entry.createdAt)}</p></div>) : <div className="list-item"><strong>No referral earnings yet.</strong><p>Share your code after login to unlock refer-and-earn.</p></div>}</div>
          </article>
        </aside>

        <div className="student-main">
          <article className="panel">
            <div className="panel-heading compact-heading"><h3>Storefront</h3><p>{loadingStorefront ? "Refreshing available series..." : "Choose a plan, apply a coupon if available, and unlock the test series for your year profile."}</p></div>
            <div className="list-stack">{catalog.length === 0 ? <div className="list-item"><strong>No series found.</strong><p>Try another subject or check back shortly.</p></div> : catalog.map((series) => <div className="catalog-card" key={series.id}><div className="list-item-header"><div><strong>{series.title}</strong><p>{series.subject} | {series.tests.length} available tests{series.contributor ? ` | Seller: ${series.contributor.name}` : ""}</p></div><span className="chip">{series.hasAccess ? "Unlocked" : "Locked"}</span></div><p>{series.description}</p><div className="badge-row">{series.couponRequired ? <span className="chip">Coupon required</span> : null}{series.tags.map((tag) => <span className="chip" key={`${series.id}-${tag}`}>{tag}</span>)}</div><div className="plan-selector">{series.pricePlans.map((plan) => <button className={`plan-pill ${selectedPlans[series.id] === plan.id ? "active" : ""}`} key={plan.id} type="button" onClick={() => setSelectedPlans((current) => ({ ...current, [series.id]: plan.id }))}>{plan.label}<span>Rs {plan.price}</span></button>)}</div>{series.hasAccess ? <div className="feature-card compact-stack"><strong>Access active till {series.activeEnrollment ? formatDateTime(series.activeEnrollment.validUntil) : "now"}</strong>{series.tests.length === 0 ? <p>No test from this series is currently available for your year profile.</p> : <div className="list-stack compact-stack">{series.tests.map((test) => <div className="list-item" key={test.id}><div className="list-item-header"><div><strong>{test.title}</strong><p>{test.durationMinutes} minutes | {test.questions.length} questions | {formatYears(test.availabilityYears)}</p></div><button className="primary-button" type="button" onClick={() => startAttempt(test)}>Start Test</button></div><div className="badge-row"><span className="chip">{test.gateSyllabusOnly ? "GATE only" : "Open syllabus"}</span><span className="chip">Submission: {test.submissionPolicy}</span></div></div>)}</div>}</div> : <div className="checkout-card"><label>Coupon Code<input value={couponCodes[series.id] ?? ""} onChange={(event) => setCouponCodes((current) => ({ ...current, [series.id]: event.target.value.toUpperCase() }))} placeholder={series.couponRequired ? "Enter required coupon" : "Optional coupon"} /></label><div className="button-row"><button className="primary-button" type="button" onClick={() => void purchaseSeries(series.id)} disabled={paymentBusy || (series.couponRequired && !(couponCodes[series.id] ?? "").trim())}>{paymentBusy ? "Activating..." : series.couponRequired ? "Apply Coupon And Unlock" : "Unlock Access"}</button></div><p className="muted">{series.couponRequired ? "A valid coupon is required before access can be unlocked." : `Access stays linked to ${user.email} for the selected validity period.`}</p><p className="muted">Available wallet credit is automatically used on checkout before final payment.</p></div>}</div>)}</div>
          </article>

          <article className="panel">
            <div className="panel-heading compact-heading"><h3>Attempt History</h3><p>Every attempt is preserved under the logged-in student account.</p></div>
            <div className="list-stack">{loadingAttempts ? <div className="list-item"><p>Loading attempts...</p></div> : null}{!loadingAttempts && attempts.length === 0 ? <div className="list-item"><strong>No attempts recorded yet.</strong><p>Once you submit a test, scores and analytics will appear here.</p></div> : attempts.map((attempt) => <div className="list-item" key={attempt.attemptId}><div className="list-item-header"><div><strong>{attempt.testTitle}</strong><p>{attempt.subject} | {attempt.year} | {formatDateTime(attempt.completedAt)}</p></div><div className="badge-row"><span className="chip">Score: {formatNumber(attempt.score)}</span><span className="chip">Answered: {attempt.answeredCount}</span><span className="chip">Time: {formatDuration(attempt.timeSpentSeconds)}</span></div></div><p>Correct {attempt.correctCount} | Wrong {attempt.wrongCount} | Skipped {attempt.skippedCount}</p></div>)}</div>
          </article>

          {user.role === "contributor" ? <section className="panel motion-rise motion-delay-3"><div className="panel-heading compact-heading"><h3>Contributor Marketplace</h3><p>Submit your own test series proposal to list it on the platform.</p></div><form className="stack-form" onSubmit={submitContributorListing}><label>Series Title<input value={contributorForm.title} onChange={(event) => setContributorForm((current) => ({ ...current, title: event.target.value }))} required /></label><label>Subject<select value={contributorForm.subject} onChange={(event) => setContributorForm((current) => ({ ...current, subject: event.target.value }))}>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label><label>Headline<input value={contributorForm.headline} onChange={(event) => setContributorForm((current) => ({ ...current, headline: event.target.value }))} required /></label><label>Description<textarea value={contributorForm.description} onChange={(event) => setContributorForm((current) => ({ ...current, description: event.target.value }))} rows={3} required /></label><label>Tags<input value={contributorForm.tags} onChange={(event) => setContributorForm((current) => ({ ...current, tags: event.target.value }))} placeholder="algorithms, mock, premium" /></label><label>Revenue Share %<input type="number" min={10} max={90} value={contributorForm.revenueSharePercent} onChange={(event) => setContributorForm((current) => ({ ...current, revenueSharePercent: Number(event.target.value) }))} /></label><div className="check-grid">{eligibleTests.map((test) => <label className="toggle-card" key={test.id}><input type="checkbox" checked={contributorForm.testIds.includes(test.id)} onChange={() => setContributorForm((current) => ({ ...current, testIds: current.testIds.includes(test.id) ? current.testIds.filter((item) => item !== test.id) : [...current.testIds, test.id] }))} /><span>{test.title}<small>{test.subject} | {test.questions.length} questions</small></span></label>)}</div><div className="pricing-grid">{contributorForm.pricePlans.map((plan, index) => <label key={plan.id}>{plan.label}<input type="number" min={0} value={plan.price} onChange={(event) => setContributorForm((current) => ({ ...current, pricePlans: current.pricePlans.map((item, planIndex) => planIndex === index ? { ...item, price: Number(event.target.value) } : item) }))} /></label>)}</div><button className="secondary-button" type="submit">Submit Listing</button></form></section> : null}
        </div>
      </section>

      {examSection}
      {resultSection}
    </div>
  );
}

function QuestionInput({ question, response, onChange, disabled = false }: { question: Question; response: AttemptAnswer | undefined; onChange: (value: AttemptAnswer | undefined) => void; disabled?: boolean; }) {
  if (question.type === "MCQ") {
    return <>{question.options?.map((option, index) => { const value = String.fromCharCode(65 + index); return <label className="option-row" key={`${question.id}-${value}`}><input type="radio" checked={response === value} onChange={() => onChange(value)} disabled={disabled} /><span><strong>{value}.</strong> {option}</span></label>; })}</>;
  }

  if (question.type === "MSQ") {
    const selected = Array.isArray(response) ? response : [];
    return <>{question.options?.map((option, index) => { const value = String.fromCharCode(65 + index); const checked = selected.includes(value); return <label className="option-row" key={`${question.id}-${value}`}><input type="checkbox" checked={checked} onChange={() => { const next = checked ? selected.filter((item) => item !== value) : [...selected, value].sort(); onChange(next.length ? next : undefined); }} disabled={disabled} /><span><strong>{value}.</strong> {option}</span></label>; })}</>;
  }

  return <label>Numeric Answer<input value={typeof response === "string" ? response : ""} onChange={(event) => onChange(event.target.value || undefined)} inputMode="decimal" disabled={disabled} /></label>;
}

function Calculator({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const buttons = ["sin(", "cos(", "tan(", "log(", "ln(", "sqrt(", "pi", "^", "(", ")", "7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "+"];

  function append(token: string) {
    onChange(value === "0" ? token : `${value}${token}`);
  }

  function evaluate() {
    try {
      const expression = value.replace(/\^/g, "**").replace(/\bpi\b/gi, "Math.PI").replace(/\bsin\(/g, "Math.sin(").replace(/\bcos\(/g, "Math.cos(").replace(/\btan\(/g, "Math.tan(").replace(/\bsqrt\(/g, "Math.sqrt(").replace(/\blog\(/g, "Math.log10(").replace(/\bln\(/g, "Math.log(");
      const result = Function(`"use strict"; return (${expression});`)();
      onChange(Number.isFinite(result) ? formatNumber(Number(result)) : "Error");
    } catch {
      onChange("Error");
    }
  }

  return <div className="calculator"><input id="calculatorDisplay" value={value} readOnly /><div className="calculator-grid">{buttons.map((button) => <button className="calc-btn" key={button} type="button" onClick={() => append(button)}>{button}</button>)}<button className="calc-btn secondary-btn" type="button" onClick={evaluate}>=</button><button className="calc-btn danger-btn" type="button" onClick={() => onChange("0")}>C</button><button className="calc-btn secondary-btn" type="button" onClick={() => onChange(value.length <= 1 ? "0" : value.slice(0, -1))}>DEL</button></div></div>;
}

function sumMarks(test: Test) {
  return test.questions.reduce((sum, question) => sum + question.marks, 0);
}

function isAnswered(value: AttemptAnswer | undefined) {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return value !== undefined && String(value).trim() !== "";
}

function formatDateTime(value: string) {
  return new Date(value).toLocaleString("en-IN", { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function formatDuration(totalSeconds: number) {
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}

function formatNumber(value: number) {
  return Number.isInteger(value) ? value.toFixed(0) : value.toFixed(2);
}

function formatYears(years: AcademicYear[]) {
  return years.length === YEAR_OPTIONS.length ? "All years" : years.join(", ");
}

function formatResponse(value: AttemptAnswer | undefined) {
  if (Array.isArray(value)) {
    return value.join(", ");
  }
  if (!value) {
    return "Not answered";
  }
  return value;
}

function buildAttemptPayload(exam: ExamSession, user: User, mode: "manual" | "auto") {
  return {
    testId: exam.test.id,
    studentName: user.name,
    year: user.year ?? "Passout",
    startedAt: exam.startedAt,
    submissionMode: mode,
    answers: exam.answers
  };
}

function isFullscreenActive() {
  return typeof document !== "undefined" && Boolean(document.fullscreenElement);
}

function submitAttemptKeepalive(exam: ExamSession, user: User, mode: "manual" | "auto") {
  void fetch("/api/attempts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildAttemptPayload(exam, user, mode)),
    keepalive: true
  });
}

function resolveSecureExitMode(submissionPolicy: Test["submissionPolicy"]): "manual" | "auto" {
  return submissionPolicy === "manual" ? "manual" : "auto";
}

function announceAttemptSync() {
  if (typeof window === "undefined") {
    return;
  }
  window.localStorage.setItem("trinetra_attempt_updated", String(Date.now()));
}

function resolvePortalAlertTone(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("invalid") || normalized.includes("unable") || normalized.includes("required") || normalized.includes("error")
    ? "alert-error"
    : "alert-success";
}
