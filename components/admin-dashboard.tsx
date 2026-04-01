"use client";

import { useEffect, useRef, useState } from "react";
import type {
  AcademicYear,
  AdminTestUpdatePayload,
  Coupon,
  CreateCouponPayload,
  CreateSeriesPayload,
  Purchase,
  Question,
  Test,
  TestSeries,
  User,
  ValidityPlan
} from "@/lib/types";
import { DEFAULT_VALIDITY_PLANS, YEAR_OPTIONS } from "@/lib/seed";
import { supabase } from "@/lib/supabaseClient";
import { MathText } from "@/components/math-text";

type AdminDashboardProps = {
  subjects: string[];
  initialTests: Test[];
};

type ManualQuestionDraft = {
  prompt: string;
  topic: string;
  section: string;
  type: Question["type"];
  marks: number;
  negativeMarks: number;
  options: string;
  answer: string;
  imageUrl: string;
};

type JsonImportTest = {
  title: string;
  subject: string;
  durationMinutes: number;
  scheduledStart?: string;
  submissionPolicy: Test["submissionPolicy"];
  availabilityYears: AcademicYear[];
  gateSyllabusOnly: boolean;
  notes: string;
  questions: Question[];
  feedbackEnabled?: boolean;
  feedbackMandatory?: boolean;
  feedbackTemplate?: Record<string, unknown> | null;
  unsavedAnswerWarning?: boolean;
};

type SectionImport = {
  section: string;
  fileName: string;
  questions: Question[];
};

type ReviewQuestionDraft = {
  id: string;
  prompt: string;
  topic: string;
  type: Question["type"];
  marks: number;
  negativeMarks: number;
  optionsText: string;
  answerText: string;
  imageUrl: string;
};

type ReviewDraft = {
  testId: string;
  notes: string;
  questions: ReviewQuestionDraft[];
};

type CommerceOverview = {
  tests: Test[];
  users: User[];
  series: TestSeries[];
  coupons: Coupon[];
  listings: Array<{
    id: string;
    contributorUserId: string;
    seriesId: string;
    headline: string;
    description: string;
    revenueSharePercent: number;
    status: "draft" | "pending" | "approved" | "rejected";
    adminNote?: string;
    createdAt: string;
    contributorName: string;
    seriesTitle: string;
  }>;
  purchases: Purchase[];
  enrollments: Array<{ id: string }>;
  feedbackEntries: Array<{
    id: string;
    name: string;
    email: string;
    role: "student" | "parent" | "teacher" | "other";
    rating: number;
    message: string;
    createdAt: string;
    source?: "site" | "exam";
  }>;
  liveExamSessions: Array<{
    id: string;
    userId: string;
    studentName: string;
    email: string;
    year: AcademicYear;
    testId: string;
    testTitle: string;
    subject: string;
    startedAt: string;
    lastSeenAt: string;
  }>;
};

type SupabaseExam = {
  id: string;
  title: string;
  total_questions: number;
  duration_minutes: number;
  total_marks: number;
  is_active: boolean;
  created_at?: string;
  scheduled_start_at?: string | null;
};

type SeriesFormState = {
  title: string;
  subject: string;
  description: string;
  allowCoupons: boolean;
  couponRequired: boolean;
  marketplace: boolean;
  testIds: string[];
  tags: string;
  pricePlans: ValidityPlan[];
};

type CouponFormState = {
  code: string;
  type: "percent" | "fixed" | "waive";
  value: number;
  applicableSeriesIds: string[];
  active: boolean;
  maxUses: number;
  expiresAt: string;
};

function normalizeScheduledStart(value: string) {
  const trimmed = value.trim();
  if (!trimmed) {
    return "";
  }
  if (/[zZ]$|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }
  return parsed.toISOString();
}

const initialDraft: ManualQuestionDraft = {
  prompt: "",
  topic: "",
  section: "",
  type: "MCQ",
  marks: 2,
  negativeMarks: 0.67,
  options: "",
  answer: "",
  imageUrl: ""
};

const emptyCommerce: CommerceOverview = {
  tests: [],
  users: [],
  series: [],
  coupons: [],
  listings: [],
  purchases: [],
  enrollments: [],
  feedbackEntries: [],
  liveExamSessions: []
};

function buildDefaultPlanState(): ValidityPlan[] {
  return DEFAULT_VALIDITY_PLANS.map((plan) => ({ ...plan }));
}

function buildSeriesForm(subjects: string[]): SeriesFormState {
  return {
    title: "",
    subject: subjects[0] ?? "",
    description: "",
    allowCoupons: true,
    couponRequired: true,
    marketplace: false,
    testIds: [],
    tags: "",
    pricePlans: buildDefaultPlanState()
  };
}

export function AdminDashboard({ subjects, initialTests }: AdminDashboardProps) {
  const [authenticated, setAuthenticated] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [tests, setTests] = useState(initialTests);
  const [commerce, setCommerce] = useState<CommerceOverview>(emptyCommerce);
  const [supabaseExams, setSupabaseExams] = useState<SupabaseExam[]>([]);
  const [supabaseMessage, setSupabaseMessage] = useState<string | null>(null);
  const [supabaseBusy, setSupabaseBusy] = useState(false);
  const [supabaseSyncBusy, setSupabaseSyncBusy] = useState(false);
  const [imageUploadBusy, setImageUploadBusy] = useState(false);
  const [reviewImageUploadId, setReviewImageUploadId] = useState<string | null>(null);
  const [manualEditId, setManualEditId] = useState<string | null>(null);
  const [manualEditDraft, setManualEditDraft] = useState<ReviewQuestionDraft | null>(null);
  const [manualEditImageBusy, setManualEditImageBusy] = useState(false);
  const [selectedManagedTests, setSelectedManagedTests] = useState<Record<string, boolean>>({});
  const [liveExamSessions, setLiveExamSessions] = useState<Array<{
    session_id: string;
    student_name: string;
    roll_number: string;
    exam_id: string;
    started_at: string;
    last_activity: string;
    violation_count: number;
    answered_count: number;
  }>>([]);
  const [credentials, setCredentials] = useState({
    email: "",
    password: ""
  });
  const [manualQuestions, setManualQuestions] = useState<Question[]>([]);
  const [draft, setDraft] = useState<ManualQuestionDraft>(initialDraft);
  const [reviewDraft, setReviewDraft] = useState<ReviewDraft | null>(null);
  const [seriesForm, setSeriesForm] = useState<SeriesFormState>(() => buildSeriesForm(subjects));
  const [couponForm, setCouponForm] = useState<CouponFormState>({
    code: "",
    type: "percent",
    value: 25,
    applicableSeriesIds: [],
    active: true,
    maxUses: 100,
    expiresAt: ""
  });
  const [listingNotes, setListingNotes] = useState<Record<string, string>>({});
  const [selectedFeedback, setSelectedFeedback] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState({
    title: "",
    subject: subjects[0] ?? "",
    durationMinutes: 60,
    scheduledStart: "",
    submissionPolicy: "both" as Test["submissionPolicy"],
    questionSourceType: "manual",
    answerSourceType: "separate",
    availabilityYears: [...YEAR_OPTIONS] as AcademicYear[],
    gateSyllabusOnly: true,
    notes: "",
    feedbackEnabled: true,
    feedbackMandatory: false,
    unsavedAnswerWarning: true
  });
  const [message, setMessage] = useState<string | null>(null);
  const [jsonImportMessage, setJsonImportMessage] = useState<string | null>(null);
  const [jsonImportBusy, setJsonImportBusy] = useState(false);
  const [jsonImportBatch, setJsonImportBatch] = useState<JsonImportTest[] | null>(null);
  const [jsonFileName, setJsonFileName] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const [sectionImports, setSectionImports] = useState<SectionImport[]>([]);
  const [sectionImportName, setSectionImportName] = useState("");
  const [sectionImportMessage, setSectionImportMessage] = useState<string | null>(null);
  const sectionJsonInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let ignore = false;

    async function bootstrap() {
      setLoadingAuth(true);
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 8000);

      try {
        const [testsResponse, commerceResponse] = await Promise.all([
          fetch("/api/admin/tests", { credentials: "include", signal: controller.signal }),
          fetch("/api/admin/commerce", { credentials: "include", signal: controller.signal })
        ]);

        if (ignore) {
          return;
        }

        if (testsResponse.ok && commerceResponse.ok) {
          const testsPayload = (await testsResponse.json()) as { tests: Test[] };
          const commercePayload = (await commerceResponse.json()) as CommerceOverview;
          setAuthenticated(true);
          setTests(testsPayload.tests);
          setCommerce(commercePayload);
        }
        setLoadingAuth(false);
      } catch (error) {
        if (!ignore) {
          const isAbort =
            (error instanceof DOMException && error.name === "AbortError") ||
            (error instanceof Error && error.name === "AbortError");
          setAuthenticated(false);
          setLoadingAuth(false);
          if (!isAbort) {
            setMessage(error instanceof Error ? `Unable to check admin session. ${error.message}` : "Unable to check admin session.");
          } else {
            setMessage(null);
          }
        }
      } finally {
        window.clearTimeout(timeout);
      }
    }

    void bootstrap();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    const interval = window.setInterval(() => {
      void refreshDashboard();
    }, 15000);

    return () => {
      window.clearInterval(interval);
    };
  }, [authenticated]);

  useEffect(() => {
    if (!authenticated) {
      return;
    }
    void refreshSupabaseExams();
  }, [authenticated]);

  async function refreshDashboard() {
    try {
      const [testsResponse, commerceResponse] = await Promise.all([
        fetch("/api/admin/tests", { credentials: "include" }),
        fetch("/api/admin/commerce", { credentials: "include" })
      ]);

      if (testsResponse.ok) {
        const testsPayload = (await testsResponse.json()) as { tests: Test[] };
        setTests(testsPayload.tests);
      }

      if (commerceResponse.ok) {
        const commercePayload = (await commerceResponse.json()) as CommerceOverview;
        setCommerce(commercePayload);
      }
    } catch {
      // Ignore transient refresh failures.
    }
  }

  async function refreshSupabaseExams() {
    try {
      const response = await fetch("/api/admin/exam/list", { credentials: "include" });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json()) as { exams?: SupabaseExam[] };
      setSupabaseExams(payload.exams ?? []);
    } catch {
      // Ignore transient refresh failures.
    }
  }


  const formatSeconds = (value: number) => {
    const total = Math.max(0, Math.floor(value));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = total % 60;
    return [hours, minutes, seconds].map((unit) => String(unit).padStart(2, "0")).join(":");
  };


  async function refreshLiveExamSessions() {
    try {
      const response = await fetch("/api/admin/exam/live", { credentials: "include" });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json()) as { sessions?: typeof liveExamSessions };
      setLiveExamSessions(payload.sessions ?? []);
    } catch {
      // Ignore live refresh failures.
    }
  }

  useEffect(() => {
    if (!authenticated) {
      return;
    }
    void refreshLiveExamSessions();
    const channel = supabase
      .channel("live-exam-sessions")
      .on("postgres_changes", { event: "*", schema: "public", table: "exam_sessions" }, () => {
        void refreshLiveExamSessions();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [authenticated]);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials)
    });

    const payload = (await response.json()) as { error?: string };
    if (!response.ok) {
      setMessage(payload.error ?? "Invalid admin credentials.");
      return;
    }

    setAuthenticated(true);
    setCredentials((current) => ({ ...current, password: "" }));
    await refreshDashboard();
  }

  async function handleLogout() {
    await fetch("/api/admin/logout", { method: "POST" });
    setAuthenticated(false);
    setMessage(null);
    setReviewDraft(null);
  }

  function addManualQuestion() {
    if (!draft.prompt.trim() && !draft.imageUrl.trim()) {
      setMessage("Provide question text or an image.");
      return;
    }

    if ((draft.type === "MCQ" || draft.type === "MSQ") && !draft.options.trim()) {
      setMessage("MCQ and MSQ questions need options.");
      return;
    }

    if (!draft.answer.trim()) {
      setMessage("Answer is required.");
      return;
    }

    const question: Question = {
      id: `manual-${Date.now()}`,
      prompt: draft.prompt.trim(),
      topic: draft.topic.trim(),
      section: draft.section.trim() || form.subject,
      type: draft.type,
      marks: Number(draft.marks),
      negativeMarks: draft.type === "MCQ" ? Number(draft.negativeMarks) : 0,
      imageUrl: draft.imageUrl.trim() || undefined,
      answer:
        draft.type === "MSQ"
          ? draft.answer.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean)
          : draft.type === "NAT"
            ? draft.answer.trim()
            : draft.answer.trim().toUpperCase()
    };

    if (draft.type !== "NAT") {
      question.options = draft.options.split("\n").map((item) => item.trim()).filter(Boolean);
    }

    setManualQuestions((current) => [...current, question]);
    setDraft(initialDraft);
    setMessage(null);
  }

  function startManualEdit(question: Question) {
    setManualEditId(question.id);
    setManualEditDraft(toReviewQuestionDraft(question));
  }

  function cancelManualEdit() {
    setManualEditId(null);
    setManualEditDraft(null);
  }

  function updateManualEdit(patch: Partial<ReviewQuestionDraft>) {
    setManualEditDraft((current) => current ? { ...current, ...patch } : current);
  }

  function saveManualEdit() {
    if (!manualEditDraft || !manualEditId) {
      return;
    }
    if (!manualEditDraft.prompt.trim() && !manualEditDraft.imageUrl.trim()) {
      setMessage("Provide question text or an image.");
      return;
    }
    if ((manualEditDraft.type === "MCQ" || manualEditDraft.type === "MSQ") && !manualEditDraft.optionsText.trim()) {
      setMessage("MCQ and MSQ questions need options.");
      return;
    }
    if (!manualEditDraft.answerText.trim()) {
      setMessage("Answer is required.");
      return;
    }
    const updated = fromReviewQuestionDraft(manualEditDraft);
    setManualQuestions((current) => current.map((question) => (question.id === manualEditId ? updated : question)));
    setManualEditId(null);
    setManualEditDraft(null);
    setMessage(null);
  }

  async function uploadQuestionImage(file: File) {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch("/api/admin/exam/upload-image", {
      method: "POST",
      body: formData
    });
    const payload = (await response.json()) as { url?: string; error?: string };
    if (!response.ok || !payload.url) {
      throw new Error(payload.error ?? "Unable to upload image.");
    }
    return payload.url;
  }

  async function handleDraftImageUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setImageUploadBusy(true);
    setMessage(null);
    try {
      const url = await uploadQuestionImage(file);
      setDraft((current) => ({ ...current, imageUrl: url }));
      setMessage("Image uploaded successfully.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to upload image.");
    } finally {
      setImageUploadBusy(false);
      event.target.value = "";
    }
  }

  async function handleReviewImageUpload(index: number, event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    const question = reviewDraft?.questions[index];
    if (!question) {
      return;
    }
    setReviewImageUploadId(question.id);
    setMessage(null);
    try {
      const url = await uploadQuestionImage(file);
      updateReviewQuestion(index, { imageUrl: url });
      setMessage("Image uploaded successfully.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to upload image.");
    } finally {
      setReviewImageUploadId(null);
      event.target.value = "";
    }
  }

  async function handleManualEditImageUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !manualEditDraft) {
      return;
    }
    setManualEditImageBusy(true);
    setMessage(null);
    try {
      const url = await uploadQuestionImage(file);
      updateManualEdit({ imageUrl: url });
      setMessage("Image uploaded successfully.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to upload image.");
    } finally {
      setManualEditImageBusy(false);
      event.target.value = "";
    }
  }

  function normalizeOptionList(value: unknown) {
    if (Array.isArray(value)) {
      return value.map((item) => String(item).trim()).filter(Boolean);
    }
    if (typeof value === "string") {
      const cleaned = value.trim();
      if (!cleaned) return [];
      return cleaned.split(/\r?\n|\||;/).map((item) => item.trim()).filter(Boolean);
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      const orderedKeys = ["a", "b", "c", "d", "e", "A", "B", "C", "D", "E"];
      const entries = orderedKeys
        .filter((key) => record[key] !== undefined)
        .map((key) => String(record[key]).trim())
        .filter(Boolean);
      if (entries.length) {
        return entries;
      }
      return Object.values(record)
        .map((item) => String(item).trim())
        .filter(Boolean);
    }
    return [];
  }

  function resolveAnswerLetter(value: unknown, options: string[]) {
    if (value === undefined || value === null) return "";
    if (typeof value === "number") {
      const index = value >= 1 ? value - 1 : value;
      if (index >= 0 && index < options.length) {
        return String.fromCharCode(65 + index);
      }
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return "";
      const upper = trimmed.toUpperCase();
      if (/^[A-Z]$/.test(upper)) {
        return upper;
      }
      if (/^\d+$/.test(trimmed)) {
        const numeric = Number(trimmed);
        const index = numeric >= 1 ? numeric - 1 : numeric;
        if (index >= 0 && index < options.length) {
          return String.fromCharCode(65 + index);
        }
      }
      const matchIndex = options.findIndex((option) => option.trim().toLowerCase() === trimmed.toLowerCase());
      if (matchIndex >= 0) {
        return String.fromCharCode(65 + matchIndex);
      }
    }
    return "";
  }

  function parseJsonQuestion(raw: Record<string, unknown>, index: number, sectionOverride?: string): Question {
    const rawType = String(raw.type ?? raw.questionType ?? raw.kind ?? raw.question_type ?? "").toUpperCase();
    const type = rawType === "MSQ" || rawType === "NAT" || rawType === "MCQ" ? rawType : "MCQ";
    const prompt = extractPrompt(raw).trim();
    const topic = String(raw.topic ?? raw.topicName ?? raw.unit ?? raw.unit_name ?? "").trim();
    const section = String(
      sectionOverride ??
      raw.section ??
      raw.sectionTitle ??
      raw.section_name ??
      raw.subject ??
      raw.subjectName ??
      raw.topic_group ??
      "General"
    ).trim();
    if (!prompt) {
      throw new Error(`Question ${index + 1}: Missing prompt.`);
    }

    const options = normalizeOptionList(
      raw.options ??
      raw.choices ??
      raw.choice ??
      raw.answers ??
      raw.optionsList ??
      raw.option_list ??
      raw.mcq_options ??
      raw.option ??
      raw.options_map ??
      raw.options_dict ??
      raw.optionsSet ??
      (typeof raw.question === "object" ? (raw.question as Record<string, unknown>).options : undefined) ??
      raw.options
    );
    if ((type === "MCQ" || type === "MSQ") && options.length < 2) {
      throw new Error(`Question ${index + 1}: MCQ/MSQ needs at least 2 options.`);
    }

    const marks = Number(raw.marks ?? raw.mark ?? raw.score ?? raw.points ?? raw.max_marks ?? raw.maximum_marks ?? (type === "MSQ" ? 2 : 1));
    const negativeMarksDefault = type === "MCQ" ? (marks >= 2 ? 0.67 : 0.33) : 0;
    const negativeMarks = Number(raw.negativeMarks ?? raw.negative ?? negativeMarksDefault);

    let answer: Question["answer"];
    if (type === "NAT") {
      const natAnswer = raw.answer ?? raw.correct ?? raw.correctAnswer ?? raw.correct_answer ?? raw.key ?? raw.solution ?? raw.correct_option ?? "";
      answer = String(natAnswer).trim();
    } else if (type === "MSQ") {
      const msqRaw = raw.answer ?? raw.correct ?? raw.correctAnswer ?? raw.correct_answer ?? raw.key ?? raw.solution ?? raw.correct_option ?? [];
      const items = Array.isArray(msqRaw)
        ? msqRaw
        : typeof msqRaw === "string"
          ? msqRaw.split(/[,|]/)
          : [msqRaw];
      const normalized = items
        .map((item) => resolveAnswerLetter(item, options))
        .map((item) => item.trim())
        .filter(Boolean);
      if (!normalized.length) {
        throw new Error(`Question ${index + 1}: MSQ answer is missing or invalid.`);
      }
      answer = Array.from(new Set(normalized)).sort();
    } else {
      const mcqRaw = raw.answer ?? raw.correct ?? raw.correctAnswer ?? raw.correct_answer ?? raw.key ?? raw.solution ?? raw.correct_option ?? "";
      const letter = resolveAnswerLetter(mcqRaw, options);
      if (!letter) {
        throw new Error(`Question ${index + 1}: MCQ answer is missing or invalid.`);
      }
      answer = letter;
    }

    return {
      id: String(raw.id ?? `json-${Date.now()}-${index}`),
      type,
      prompt,
      topic: topic || "General",
      section: section || "General",
      marks: Number.isFinite(marks) ? marks : 1,
      negativeMarks: Number.isFinite(negativeMarks) ? negativeMarks : 0,
      options: type === "NAT" ? undefined : options,
      answer,
      imageUrl: String(
        raw.image_url ??
          raw.imageUrl ??
          raw.image ??
          raw.image_path ??
          raw.imagePath ??
          raw.imageLink ??
          raw.image_link ??
          ""
      ).trim() || undefined
    };
  }

  function extractPrompt(raw: Record<string, unknown>) {
    const direct = raw.prompt ?? raw.question ?? raw.text ?? raw.question_text ?? raw.questionText ?? raw.statement ?? raw.title ?? "";
    if (typeof direct === "string") {
      return direct;
    }
    if (typeof raw.question === "object" && raw.question) {
      const nested = raw.question as Record<string, unknown>;
      const nestedPrompt = nested.prompt ?? nested.text ?? nested.question ?? nested.question_text ?? nested.statement ?? "";
      if (typeof nestedPrompt === "string") {
        return nestedPrompt;
      }
    }
    return "";
  }

  function parseJsonQuestions(value: unknown) {
    if (!value) {
      throw new Error("JSON file is empty.");
    }

    if (Array.isArray(value)) {
      return { questions: value.map((item, index) => parseJsonQuestion(item as Record<string, unknown>, index)) };
    }

    if (typeof value === "object") {
      const payload = value as Record<string, unknown>;
      function resolveDurationMinutes(raw: Record<string, unknown>, fallback: number) {
        const timerValue = Number(raw.durationMinutes ?? raw.timerMinutes ?? raw.timer ?? raw.duration ?? raw.durationSeconds ?? raw.timerSeconds ?? fallback);
        if (Number.isFinite(timerValue)) {
          if (raw.durationSeconds || raw.timerSeconds) {
            return Math.max(10, Math.round(timerValue / 60));
          }
          if (timerValue > 600) {
            return Math.max(10, Math.round(timerValue / 60));
          }
          return Math.max(10, Math.round(timerValue));
        }
        return fallback;
      }

      const metaPayload = (payload.test_metadata ?? payload.meta ?? payload.metadata) as Record<string, unknown> | undefined;

      if (Array.isArray(payload.sections)) {
        const sectionItems = payload.sections as Array<Record<string, unknown>>;
        const questions: Question[] = [];
        sectionItems.forEach((section, sectionIndex) => {
          const sectionTitle = String(section.title ?? section.name ?? section.section ?? `Section ${sectionIndex + 1}`).trim() || `Section ${sectionIndex + 1}`;
          const rawQuestions = Array.isArray(section.questions) ? section.questions : [];
          if (!rawQuestions.length) {
            throw new Error(`Section ${sectionIndex + 1} (${sectionTitle}): Missing questions array.`);
          }
          rawQuestions.forEach((item, qIndex) => {
            questions.push(parseJsonQuestion(item as Record<string, unknown>, qIndex, sectionTitle));
          });
        });
        return { questions, meta: metaPayload ?? payload };
      }

      if (Array.isArray(payload.tests)) {
        const tests = payload.tests.map((item, index) => {
          const rawTest = item as Record<string, unknown>;
          let questions: Question[] = [];
          if (Array.isArray(rawTest.sections)) {
            (rawTest.sections as Array<Record<string, unknown>>).forEach((section, sectionIndex) => {
              const sectionTitle = String(section.title ?? section.name ?? section.section ?? `Section ${sectionIndex + 1}`).trim() || `Section ${sectionIndex + 1}`;
              const rawQuestions = Array.isArray(section.questions) ? section.questions : [];
              if (!rawQuestions.length) {
                throw new Error(`Test ${index + 1} (${rawTest.title ?? "Untitled"}): Section ${sectionIndex + 1} missing questions.`);
              }
              rawQuestions.forEach((question, qIndex) => {
                questions.push(parseJsonQuestion(question as Record<string, unknown>, qIndex, sectionTitle));
              });
            });
          } else if (Array.isArray(rawTest.questions)) {
            questions = rawTest.questions.map((question, qIndex) => parseJsonQuestion(question as Record<string, unknown>, qIndex));
          }
          if (!questions.length) {
            throw new Error(`Test ${index + 1}: Missing questions array.`);
          }
          return {
            title: String(rawTest.title ?? `Imported Test ${index + 1}`).trim() || `Imported Test ${index + 1}`,
            subject: String(rawTest.subject ?? form.subject ?? subjects[0] ?? "General Aptitude").trim(),
            durationMinutes: resolveDurationMinutes(rawTest, Number(form.durationMinutes ?? 60)),
            scheduledStart: String(rawTest.scheduledStart ?? rawTest.scheduled_start ?? rawTest.start_time ?? rawTest.startTime ?? ""),
            submissionPolicy: (rawTest.submissionPolicy as Test["submissionPolicy"]) ?? form.submissionPolicy,
            availabilityYears: Array.isArray(rawTest.availabilityYears) && rawTest.availabilityYears.length
              ? (rawTest.availabilityYears as AcademicYear[])
              : [...YEAR_OPTIONS],
            gateSyllabusOnly: rawTest.gateSyllabusOnly === false ? false : true,
            notes: String(rawTest.notes ?? "Imported from JSON file.").trim(),
            questions,
            feedbackEnabled: rawTest.feedbackEnabled === false ? false : form.feedbackEnabled,
            feedbackMandatory: rawTest.feedbackMandatory === true ? true : form.feedbackMandatory,
            feedbackTemplate: (rawTest.feedbackTemplate as Record<string, unknown> | null) ?? null,
            unsavedAnswerWarning: rawTest.unsavedAnswerWarning === false ? false : form.unsavedAnswerWarning
          };
        });
        return { tests };
      }

      const questionsRaw = payload.questions ?? payload.items ?? payload.data;
      if (Array.isArray(questionsRaw)) {
        return {
          questions: questionsRaw.map((item, index) => parseJsonQuestion(item as Record<string, unknown>, index)),
          meta: metaPayload ?? payload
        };
      }
    }

    throw new Error("Unsupported JSON format. Provide a questions array or a tests array.");
  }

  async function handleJsonImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    setJsonImportMessage(null);
    setJsonImportBatch(null);
    setJsonFileName(file.name);

    try {
      const text = await file.text();
      const cleaned = text.replace(/^\uFEFF/, "");
      const parsed = parseJsonQuestions(JSON.parse(cleaned));

      if ("tests" in parsed && parsed.tests) {
        setJsonImportBatch(parsed.tests);
        setJsonImportMessage(`Loaded ${parsed.tests.length} tests from JSON. Click "Create Tests From JSON" to save them.`);
        return;
      }

      if ("questions" in parsed && parsed.questions.length) {
        setManualQuestions(parsed.questions);
        const meta = "meta" in parsed ? (parsed.meta as Record<string, unknown>) : undefined;
        if (meta) {
          const metaTimerValue = Number(meta.durationMinutes ?? meta.timerMinutes ?? meta.timer ?? meta.duration ?? meta.durationSeconds ?? meta.timerSeconds ?? form.durationMinutes);
          let resolvedDuration = form.durationMinutes;
          if (Number.isFinite(metaTimerValue)) {
            const hasSeconds = Boolean(meta.durationSeconds ?? meta.timerSeconds);
            resolvedDuration = hasSeconds || metaTimerValue > 600
              ? Math.max(10, Math.round(metaTimerValue / 60))
              : Math.max(10, Math.round(metaTimerValue));
          }
          setForm((current) => ({
            ...current,
            subject: String(meta.subject ?? meta.course ?? current.subject),
            durationMinutes: resolvedDuration,
            scheduledStart: String(meta.scheduledStart ?? meta.scheduled_start ?? meta.start_time ?? meta.startTime ?? current.scheduledStart ?? ""),
            submissionPolicy: (meta.submissionPolicy as Test["submissionPolicy"]) ?? current.submissionPolicy,
            availabilityYears: Array.isArray(meta.availabilityYears) && meta.availabilityYears.length
              ? (meta.availabilityYears as AcademicYear[])
              : current.availabilityYears,
            gateSyllabusOnly: meta.gateSyllabusOnly === false ? false : current.gateSyllabusOnly,
            notes: String(meta.notes ?? current.notes),
            feedbackEnabled: meta.feedbackEnabled === false ? false : current.feedbackEnabled,
            feedbackMandatory: meta.feedbackMandatory === true ? true : current.feedbackMandatory,
            unsavedAnswerWarning: meta.unsavedAnswerWarning === false ? false : current.unsavedAnswerWarning
          }));
        }
        setJsonImportMessage(`Imported ${parsed.questions.length} questions into the manual builder.`);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to read JSON file.";
      setJsonImportMessage(message);
    } finally {
      event.target.value = "";
    }
  }

  async function handleSectionJsonImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    const sectionName = sectionImportName.trim();
    if (!sectionName) {
      setSectionImportMessage("Please enter a section name before uploading.");
      event.target.value = "";
      return;
    }

    setSectionImportMessage(null);
    try {
      const text = await file.text();
      const cleaned = text.replace(/^\uFEFF/, "");
      const parsed = parseJsonQuestions(JSON.parse(cleaned));
      let questions: Question[] | null = null;

      if ("tests" in parsed && parsed.tests) {
        if (parsed.tests.length !== 1) {
          throw new Error("Section upload supports a single test JSON file.");
        }
        questions = parsed.tests[0].questions;
      } else if ("questions" in parsed && parsed.questions.length) {
        questions = parsed.questions;
      }

      if (!questions || !questions.length) {
        throw new Error("No questions found in the section JSON file.");
      }

      const sectionQuestions = questions.map((question) => ({
        ...question,
        section: sectionName
      }));

      setSectionImports((current) => {
        const filtered = current.filter((item) => item.section !== sectionName);
        return [...filtered, { section: sectionName, fileName: file.name, questions: sectionQuestions }];
      });
      setSectionImportMessage(`Added ${sectionQuestions.length} questions to section "${sectionName}".`);
      setSectionImportName("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to read section JSON file.";
      setSectionImportMessage(message);
    } finally {
      event.target.value = "";
    }
  }

  function removeSectionImport(sectionName: string) {
    setSectionImports((current) => current.filter((item) => item.section !== sectionName));
  }

  async function createTestsFromJsonBatch() {
    if (!jsonImportBatch?.length) {
      return;
    }

    setJsonImportBusy(true);
    setJsonImportMessage(null);

    try {
      let lastTests: Test[] | null = null;
      for (const item of jsonImportBatch) {
        const response = await fetch("/api/admin/tests", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: item.title,
            subject: item.subject,
            durationMinutes: item.durationMinutes,
            submissionPolicy: item.submissionPolicy,
            availabilityYears: item.availabilityYears,
            gateSyllabusOnly: item.gateSyllabusOnly,
            notes: item.notes,
            scheduledStart: normalizeScheduledStart(item.scheduledStart ?? ""),
            questionSourceType: "manual",
            answerSourceType: "separate",
            assetSummary: {
              questionFiles: [],
              answerFiles: [],
              folderFiles: []
            },
            questions: item.questions
          })
        });

        const payload = (await response.json()) as { tests?: Test[]; error?: string };
        if (!response.ok || !payload.tests) {
          throw new Error(payload.error ?? `Unable to create ${item.title}.`);
        }
        lastTests = payload.tests;
      }

      if (lastTests) {
        setTests(lastTests);
      }
      setJsonImportBatch(null);
      setJsonImportMessage(`Created ${jsonImportBatch.length} tests from JSON.`);
      await refreshDashboard();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create tests from JSON.";
      setJsonImportMessage(message);
    } finally {
      setJsonImportBusy(false);
    }
  }

  async function createSupabaseExamsFromJson() {
    setSupabaseMessage(null);

    const sectionQuestions = sectionImports.length
      ? sectionImports.flatMap((section) => section.questions)
      : [];
    const examsPayload = sectionQuestions.length
      ? [{
        title: form.title.trim(),
        subject: form.subject,
        durationMinutes: form.durationMinutes,
        scheduledStart: normalizeScheduledStart(form.scheduledStart ?? ""),
        notes: form.notes,
        questions: sectionQuestions,
        feedbackEnabled: form.feedbackEnabled,
        feedbackMandatory: form.feedbackMandatory,
        feedbackTemplate: null,
        unsavedAnswerWarning: form.unsavedAnswerWarning
      }]
      : jsonImportBatch?.length
        ? jsonImportBatch.map((item) => ({
          title: item.title,
          subject: item.subject,
          durationMinutes: item.durationMinutes,
          scheduledStart: normalizeScheduledStart(item.scheduledStart ?? ""),
          notes: item.notes,
          questions: item.questions,
          feedbackEnabled: item.feedbackEnabled ?? form.feedbackEnabled,
          feedbackMandatory: item.feedbackMandatory ?? form.feedbackMandatory,
          feedbackTemplate: item.feedbackTemplate ?? null,
          unsavedAnswerWarning: item.unsavedAnswerWarning ?? form.unsavedAnswerWarning
        }))
        : manualQuestions.length
          ? [{
            title: form.title.trim(),
            subject: form.subject,
            durationMinutes: form.durationMinutes,
            scheduledStart: normalizeScheduledStart(form.scheduledStart ?? ""),
            notes: form.notes,
            questions: manualQuestions,
            feedbackEnabled: form.feedbackEnabled,
            feedbackMandatory: form.feedbackMandatory,
            feedbackTemplate: null,
            unsavedAnswerWarning: form.unsavedAnswerWarning
          }]
          : [];

    if (!examsPayload.length) {
      setSupabaseMessage("Upload a JSON file or add questions before creating a LIVE EXAM.");
      return;
    }

    if (examsPayload.some((exam) => !exam.title)) {
      setSupabaseMessage("Please provide a title for every test before importing to LIVE EXAM.");
      return;
    }
    setSupabaseBusy(true);

    try {
      const response = await fetch("/api/admin/exam/import-json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exams: examsPayload })
      });
      const payload = (await response.json()) as { exams?: Array<{ examId: string; title: string }>; error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to import LIVE EXAMS.");
      }

      const createdCount = payload.exams?.length ?? 0;
      setSupabaseMessage(
        createdCount
          ? `Imported ${createdCount} LIVE EXAM${createdCount > 1 ? "S" : ""}.`
          : "Imported LIVE EXAM."
      );
      setSectionImports([]);
      setSectionImportMessage(null);
      await refreshSupabaseExams();
    } catch (error) {
      setSupabaseMessage(error instanceof Error ? error.message : "Unable to import LIVE EXAMS.");
    } finally {
      setSupabaseBusy(false);
    }
  }

  async function syncExistingTestsToSupabase() {
    setSupabaseMessage(null);
    setSupabaseSyncBusy(true);
    try {
      const response = await fetch("/api/admin/exam/sync-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feedbackEnabled: form.feedbackEnabled,
          feedbackMandatory: form.feedbackMandatory,
          feedbackTemplate: null,
          unsavedAnswerWarning: form.unsavedAnswerWarning
        })
      });
      const payload = (await response.json()) as { total?: number; error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to sync tests.");
      }
      setSupabaseMessage(`Synced ${payload.total ?? 0} existing tests to LIVE EXAM.`);
      await refreshSupabaseExams();
    } catch (error) {
      setSupabaseMessage(error instanceof Error ? error.message : "Unable to sync LIVE EXAMS.");
    } finally {
      setSupabaseSyncBusy(false);
    }
  }

  async function syncSelectedManagedTests() {
    const selectedIds = Object.keys(selectedManagedTests).filter((id) => selectedManagedTests[id]);
    if (!selectedIds.length) {
      setSupabaseMessage("Select at least one managed test to sync to LIVE EXAM.");
      return;
    }
    setSupabaseMessage(null);
    setSupabaseSyncBusy(true);
    try {
      const response = await fetch("/api/admin/exam/sync-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testIds: selectedIds,
          feedbackEnabled: form.feedbackEnabled,
          feedbackMandatory: form.feedbackMandatory,
          feedbackTemplate: null,
          unsavedAnswerWarning: form.unsavedAnswerWarning
        })
      });
      const payload = (await response.json()) as { total?: number; error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to sync selected tests.");
      }
      setSupabaseMessage(`Synced ${payload.total ?? 0} selected tests to LIVE EXAM.`);
      setSelectedManagedTests({});
      await refreshSupabaseExams();
    } catch (error) {
      setSupabaseMessage(error instanceof Error ? error.message : "Unable to sync selected LIVE EXAMS.");
    } finally {
      setSupabaseSyncBusy(false);
    }
  }

  function toggleManagedTestSelection(id: string) {
    setSelectedManagedTests((current) => ({ ...current, [id]: !current[id] }));
  }

  function toggleAllManagedTests(selectAll: boolean) {
    if (!selectAll) {
      setSelectedManagedTests({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const test of tests) {
      next[test.id] = true;
    }
    setSelectedManagedTests(next);
  }

  async function deleteLiveExam(examId: string) {
    if (!examId) {
      return;
    }
    const confirmed = window.confirm("Are you sure you want to delete this test? This action cannot be undone.");
    if (!confirmed) {
      return;
    }
    try {
      const response = await fetch("/api/admin/exam/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examIds: [examId] })
      });
      const payload = (await response.json()) as { error?: string; deleted?: number };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to delete live exams.");
      }
      await refreshSupabaseExams();
      setSupabaseMessage("Test deleted successfully.");
    } catch (error) {
      setSupabaseMessage(error instanceof Error ? error.message : "Unable to delete live exams.");
    }
  }

  async function createTest(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setSubmitting(true);

    try {
      if (manualQuestions.length === 0) {
        throw new Error("Add at least one question in the Manual Question Builder before creating the test.");
      }

      const response = await fetch("/api/admin/tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          scheduledStart: normalizeScheduledStart(form.scheduledStart ?? ""),
          questionSourceType: "manual",
          answerSourceType: "separate",
          notes:
            form.notes.trim() ||
            "Created in the server-backed Trinetra platform using manual questions.",
          assetSummary: {
            questionFiles: [],
            answerFiles: [],
            folderFiles: []
          },
          questions: manualQuestions
        })
      });

      const payload = (await response.json()) as { test?: Test; createdTests?: Test[]; tests?: Test[]; error?: string };
      if (!response.ok || !payload.tests) {
        throw new Error(payload.error ?? "Unable to create test.");
      }

      const createdTests = payload.createdTests ?? (payload.test ? [payload.test] : []);
      setTests(payload.tests);
      setManualQuestions([]);
      setForm({
        title: "",
        subject: subjects[0] ?? "",
        durationMinutes: 60,
        scheduledStart: "",
        submissionPolicy: "both" as Test["submissionPolicy"],
        questionSourceType: "manual",
        answerSourceType: "separate",
        availabilityYears: [...YEAR_OPTIONS],
        gateSyllabusOnly: true,
        notes: "",
        feedbackEnabled: true,
        feedbackMandatory: false,
        unsavedAnswerWarning: true
      });
      await refreshDashboard();
      setMessage(
        createdTests.length > 1
          ? `Created ${createdTests.length} tests from the bulk upload.`
          : createdTests[0]
            ? `Created ${createdTests[0].title}.`
            : "Created the test."
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to create test.");
    } finally {
      setSubmitting(false);
    }
  }

  function startReview(test: Test) {
    setReviewDraft({
      testId: test.id,
      notes: test.notes,
      questions: test.questions.map(toReviewQuestionDraft)
    });
    setMessage(null);
  }

  function updateReviewQuestion(index: number, patch: Partial<ReviewQuestionDraft>) {
    setReviewDraft((current) => {
      if (!current) {
        return current;
      }
      const questions = current.questions.map((question, questionIndex) => questionIndex === index ? { ...question, ...patch } : question);
      return { ...current, questions };
    });
  }

  function removeReviewQuestion(index: number) {
    setReviewDraft((current) => {
      if (!current) {
        return current;
      }
      return { ...current, questions: current.questions.filter((_, questionIndex) => questionIndex !== index) };
    });
  }

  function addReviewQuestion() {
    setReviewDraft((current) => current ? { ...current, questions: [...current.questions, createEmptyReviewQuestion()] } : current);
  }

  async function saveReview() {
    if (!reviewDraft) {
      return;
    }

    try {
      setSavingReview(true);
      const payload: AdminTestUpdatePayload = {
        testId: reviewDraft.testId,
        notes: reviewDraft.notes.trim(),
        questions: reviewDraft.questions.map(fromReviewQuestionDraft)
      };

      const response = await fetch("/api/admin/tests", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = (await response.json()) as { tests?: Test[]; error?: string; test?: Test };
      if (!response.ok || !data.tests || !data.test) {
        throw new Error(data.error ?? "Unable to save review changes.");
      }

      setTests(data.tests);
      setReviewDraft({
        testId: data.test.id,
        notes: data.test.notes,
        questions: data.test.questions.map(toReviewQuestionDraft)
      });
      await refreshDashboard();
      setMessage(`Saved review changes for ${data.test.title}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save review changes.");
    } finally {
      setSavingReview(false);
    }
  }

  async function createSeriesAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    try {
      const payload: CreateSeriesPayload = {
        title: seriesForm.title,
        subject: seriesForm.subject,
        description: seriesForm.description,
        testIds: seriesForm.testIds,
        allowCoupons: seriesForm.allowCoupons,
        couponRequired: seriesForm.couponRequired,
        marketplace: seriesForm.marketplace,
        pricePlans: seriesForm.pricePlans,
        tags: seriesForm.tags.split(",").map((item) => item.trim()).filter(Boolean)
      };

      const response = await fetch("/api/admin/commerce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-series", payload })
      });
      const result = (await response.json()) as CommerceOverview & { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to create series.");
      }

      setCommerce(result);
      setSeriesForm(buildSeriesForm(subjects));
      setMessage(`Created paid series ${payload.title}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to create series.");
    }
  }

  async function createCouponAction(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);

    try {
      const payload: CreateCouponPayload = {
        code: couponForm.code,
        type: couponForm.type,
        value: couponForm.value,
        applicableSeriesIds: couponForm.applicableSeriesIds,
        active: couponForm.active,
        maxUses: couponForm.maxUses,
        expiresAt: couponForm.expiresAt || undefined
      };

      const response = await fetch("/api/admin/commerce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create-coupon", payload })
      });
      const result = (await response.json()) as CommerceOverview & { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to create coupon.");
      }

      setCommerce(result);
      setCouponForm({
        code: "",
        type: "percent",
        value: 25,
        applicableSeriesIds: [],
        active: true,
        maxUses: 100,
        expiresAt: ""
      });
      setMessage("Coupon created successfully.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to create coupon.");
    }
  }

  async function reviewListingAction(listingId: string, status: "approved" | "rejected") {
    setMessage(null);
    try {
      const response = await fetch("/api/admin/commerce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "review-listing", payload: { listingId, status, adminNote: listingNotes[listingId] } })
      });
      const result = (await response.json()) as CommerceOverview & { error?: string };
      if (!response.ok) {
        throw new Error(result.error ?? "Unable to review listing.");
      }

      setCommerce(result);
      setMessage(`Listing ${status}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to review listing.");
    }
  }

  function toggleAvailabilityYear(year: AcademicYear) {
    setForm((current) => ({
      ...current,
      availabilityYears: current.availabilityYears.includes(year)
        ? current.availabilityYears.filter((item) => item !== year)
        : [...current.availabilityYears, year]
    }));
  }

  async function deleteTestAction(testId: string, title: string) {
    const confirmed = window.confirm(`Delete "${title}"? This will also remove linked attempts and series references.`);
    if (!confirmed) {
      return;
    }

    setMessage(null);
    const response = await fetch(`/api/admin/tests?testId=${encodeURIComponent(testId)}`, {
      method: "DELETE"
    });
    const payload = (await response.json()) as { tests?: Test[]; error?: string };
    if (!response.ok || !payload.tests) {
      setMessage(payload.error ?? "Unable to delete the test.");
      return;
    }

    setReviewDraft((current) => current?.testId === testId ? null : current);
    setTests(payload.tests);
    await refreshDashboard();
    setMessage(`Deleted ${title}.`);
  }

  async function deleteSeriesAction(seriesId: string, title: string) {
    const confirmed = window.confirm(`Delete series "${title}"? Purchases, enrollments, and contributor links for this series will also be removed.`);
    if (!confirmed) {
      return;
    }

    setMessage(null);
    const response = await fetch("/api/admin/commerce", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete-series", payload: { seriesId } })
    });
    const payload = (await response.json()) as CommerceOverview & { error?: string };
    if (!response.ok) {
      setMessage(payload.error ?? "Unable to delete the series.");
      return;
    }

    setCommerce(payload);
    setMessage(`Deleted series ${title}.`);
  }

  async function copyExamLink(testId: string) {
    if (typeof window === "undefined") {
      return;
    }
    const url = `${window.location.origin}/exam/${testId}`;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Exam link copied to clipboard.");
    } catch {
      setMessage(`Copy this link: ${url}`);
    }
  }

  async function publishResults(testId: string) {
    const confirmed = window.confirm("Publish results and send result emails now?");
    if (!confirmed) {
      return;
    }
    setMessage(null);
    try {
      const response = await fetch("/api/admin/results/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ examId: testId })
      });
      const payload = (await response.json()) as { sentCount?: number; error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to publish results.");
      }
      setMessage(`Published results for ${payload.sentCount ?? 0} students.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to publish results.");
    }
  }

  function toggleFeedbackSelection(id: string) {
    setSelectedFeedback((current) => ({ ...current, [id]: !current[id] }));
  }

  function toggleAllFeedback(selectAll: boolean) {
    if (!selectAll) {
      setSelectedFeedback({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const entry of commerce.feedbackEntries) {
      next[entry.id] = true;
    }
    setSelectedFeedback(next);
  }

  async function deleteFeedbackEntries(ids: string[]) {
    if (!ids.length) {
      return;
    }
    const confirmed = window.confirm("Delete selected feedback messages? This cannot be undone.");
    if (!confirmed) {
      return;
    }
    try {
      const items = commerce.feedbackEntries
        .filter((entry) => ids.includes(entry.id))
        .map((entry) => ({ id: entry.id, source: entry.source ?? "site" }));
      const response = await fetch("/api/admin/feedback/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items })
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(payload.error ?? "Unable to delete feedback.");
      }
      setSelectedFeedback({});
      await refreshDashboard();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to delete feedback.");
    }
  }

  if (loadingAuth) {
    return <section className="panel motion-rise motion-delay-2"><p>Checking admin session...</p></section>;
  }

  if (!authenticated) {
    return (
      <section className="panel narrow-panel auth-card auth-card-admin">
        <div className="panel-heading">
          <div>
            <h2>Admin Access</h2>
            <p>Sign in with your real admin email and password. Admin access is isolated from student and contributor accounts.</p>
          </div>
        </div>
        <form className="stack-form" onSubmit={handleLogin}>
          <label>
            Admin Email
            <input value={credentials.email} onChange={(event) => setCredentials((current) => ({ ...current, email: event.target.value }))} placeholder="Enter configured admin email" type="email" required />
          </label>
          <label>
            Admin Password
            <input value={credentials.password} onChange={(event) => setCredentials((current) => ({ ...current, password: event.target.value }))} type="password" placeholder="Enter admin password" required />
          </label>
          <button className="primary-button" type="submit">Unlock Dashboard</button>
        </form>
        {message ? <div className={`alert-banner ${resolveAlertTone(message)}`}>{message}</div> : null}
      </section>
    );
  }

  return (
    <div className="page-stack">
      <section className="panel motion-rise motion-delay-2">
        <div className="panel-heading">
          <div>
            <h2>Admin Dashboard</h2>
            <p>Create year-specific GATE tests using the manual question builder, manage paid series, and export offline analytics for teachers.</p>
          </div>
          <div className="list-item-actions">
            <a className="secondary-button" href="/api/admin/attempts/export">Export Attempts CSV</a>
            <button className="ghost-button" type="button" onClick={handleLogout}>Logout</button>
          </div>
        </div>
        {message ? <div className={`alert-banner ${resolveAlertTone(message)}`}>{message}</div> : null}
        <section className="summary-strip motion-rise motion-delay-1">
          <article className="summary-tile"><span className="summary-label">Managed Tests</span><strong>{tests.length}</strong><p>All tests are stored server-side using the manual question builder.</p></article>
          <article className="summary-tile"><span className="summary-label">Paid Series</span><strong>{commerce.series.length}</strong><p>Admin-set plans support 1, 2, 3, 6, and 12 month validity.</p></article>
          <article className="summary-tile"><span className="summary-label">Feedback Inbox</span><strong>{commerce.feedbackEntries.length}</strong><p>Messages from students, teachers, and testers are saved here for review.</p></article>
          <article className="summary-tile"><span className="summary-label">LIVE EXAMS</span><strong>{supabaseExams.length}</strong><p>These exams power the live /exam/[id] links.</p></article>
        </section>
        <div className="section-grid admin-grid motion-rise motion-delay-2">
          <form className="panel panel-inset stack-form admin-fixed-panel" onSubmit={createTest}>
            <h3>Create Test</h3>
            <label>Test Title<input value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} placeholder="Compiler Design Mock 04" required /></label>
            <label>Subject<select value={form.subject} onChange={(event) => setForm((current) => ({ ...current, subject: event.target.value }))}>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>
            <label>Duration (minutes)<input type="number" min={15} value={form.durationMinutes} onChange={(event) => setForm((current) => ({ ...current, durationMinutes: Number(event.target.value) }))} required /></label>
            <label>Scheduled Start (optional)<input type="datetime-local" value={form.scheduledStart} onChange={(event) => setForm((current) => ({ ...current, scheduledStart: event.target.value }))} /></label>
            <div className="feature-card compact-stack">
              <strong>Security Mode</strong>
              <p>Live exams use fullscreen + violation monitoring. Exit passwords have been disabled.</p>
            </div>
            <div className="check-grid">
              <label className="toggle-card">
                <input type="checkbox" checked={form.feedbackEnabled} onChange={(event) => setForm((current) => ({ ...current, feedbackEnabled: event.target.checked }))} />
                <span>Enable Feedback Form After Exam</span>
              </label>
              <label className="toggle-card">
                <input type="checkbox" checked={form.feedbackMandatory} onChange={(event) => setForm((current) => ({ ...current, feedbackMandatory: event.target.checked }))} />
                <span>Feedback Mandatory Before Results</span>
              </label>
              <label className="toggle-card">
                <input type="checkbox" checked={form.unsavedAnswerWarning} onChange={(event) => setForm((current) => ({ ...current, unsavedAnswerWarning: event.target.checked }))} />
                <span>Warn Before Leaving Unsaved Answer</span>
              </label>
            </div>
            <label>Submission Mode<select value={form.submissionPolicy} onChange={(event) => setForm((current) => ({ ...current, submissionPolicy: event.target.value as Test["submissionPolicy"] }))}><option value="both">Manual and automatic</option><option value="manual">Manual only</option><option value="automatic">Automatic only</option></select></label>
            <div className="feature-card compact-stack">
              <strong>Manual-only mode</strong>
              <p>Create tests using the manual builder or JSON import. Uploaded questions appear instantly for students.</p>
            </div>
            <div className="feature-card compact-stack">
              <div className="list-item-header">
                <strong>Year Availability</strong>
                <button className="ghost-button" type="button" onClick={() => setForm((current) => ({ ...current, availabilityYears: [...YEAR_OPTIONS] }))}>All Years</button>
              </div>
              <div className="check-grid">{YEAR_OPTIONS.map((year) => <label className="toggle-card" key={year}><input type="checkbox" checked={form.availabilityYears.includes(year)} onChange={() => toggleAvailabilityYear(year)} /><span>{year}</span></label>)}</div>
              <p className="field-hint">Choose one or more academic years. Leave all selected to publish the same test for everyone.</p>
            </div>
            <label className="toggle-card">
              <input type="checkbox" checked={form.gateSyllabusOnly} onChange={(event) => setForm((current) => ({ ...current, gateSyllabusOnly: event.target.checked }))} />
              <span>Restrict this upload to GATE-syllabus questions only</span>
            </label>
            <label>Admin Notes<textarea value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} rows={4} /></label>
            <button className="primary-button" type="submit" disabled={submitting || form.availabilityYears.length === 0}>{submitting ? "Uploading..." : "Create Test"}</button>
          </form>

          <div className="panel panel-inset page-stack">
            <div className="panel-heading compact-heading"><h3>Manual Question Builder</h3><p>Add unlimited MCQ, MSQ, and NAT questions manually when needed.</p></div>
            <div className="feature-card compact-stack">
              <strong>Import Questions (JSON)</strong>
              <p>Upload a JSON file to fill the builder automatically. You can also upload a JSON file with multiple tests.</p>
              <input
                ref={jsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleJsonImport}
                style={{ display: "none" }}
              />
              <input
                ref={sectionJsonInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleSectionJsonImport}
                style={{ display: "none" }}
              />
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={() => jsonInputRef.current?.click()}>
                  Choose JSON File
                </button>
                {jsonFileName ? <span className="chip">{jsonFileName}</span> : null}
              </div>
              <div className="section-import-card">
                <strong>Section-wise JSON (GATE)</strong>
                <p>Upload one JSON per section. Questions are shuffled inside each section only.</p>
                <div className="two-column">
                  <label>
                    Section Name
                    <input
                      value={sectionImportName}
                      onChange={(event) => setSectionImportName(event.target.value)}
                      placeholder="General Aptitude / Core Subject"
                    />
                  </label>
                  <label>
                    Upload Section JSON
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => sectionJsonInputRef.current?.click()}
                    >
                      Add Section JSON
                    </button>
                  </label>
                </div>
                {sectionImports.length ? (
                  <div className="section-import-list">
                    {sectionImports.map((section) => (
                      <div key={section.section} className="section-chip">
                        <span>{section.section}</span>
                        <span className="muted">{section.questions.length} questions • {section.fileName}</span>
                        <button type="button" className="ghost-button" onClick={() => removeSectionImport(section.section)}>
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
                {sectionImportMessage ? <div className="alert-banner">{sectionImportMessage}</div> : null}
              </div>
              <label>
                LIVE EXAM Title (optional override)
                <input
                  value={form.title}
                  onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                  placeholder="GATE Mock Test - March"
                />
              </label>
              <div className="button-row">
                <button className="secondary-button" type="button" onClick={createTestsFromJsonBatch} disabled={!jsonImportBatch || jsonImportBusy}>
                  {jsonImportBusy ? "Creating..." : "Create Tests From JSON"}
                </button>
                {jsonImportBatch ? <span className="chip">Loaded {jsonImportBatch.length} tests</span> : null}
              </div>
              <div className="button-row">
                <button className="primary-button" type="button" onClick={createSupabaseExamsFromJson} disabled={supabaseBusy}>
                  {supabaseBusy ? "Saving..." : "Create LIVE EXAM"}
                </button>
                <button className="ghost-button" type="button" onClick={syncExistingTestsToSupabase} disabled={supabaseSyncBusy}>
                  {supabaseSyncBusy ? "Syncing..." : "Sync Existing Tests"}
                </button>
              </div>
              <p className="muted">LIVE EXAMS use the Title, Subject, and Duration from the Create Test form above. Multi-test JSON uses each test title from the file.</p>
            </div>
            {jsonImportMessage ? <div className={`alert-banner ${resolveAlertTone(jsonImportMessage)}`}>{jsonImportMessage}</div> : null}
            {supabaseMessage ? <div className={`alert-banner ${resolveAlertTone(supabaseMessage)}`}>{supabaseMessage}</div> : null}
            <div className="stack-form compact-form">
              <label>Question Text<textarea value={draft.prompt} onChange={(event) => setDraft((current) => ({ ...current, prompt: event.target.value }))} rows={3} /></label>
              <label>Section<input value={draft.section} onChange={(event) => setDraft((current) => ({ ...current, section: event.target.value }))} placeholder="General Aptitude / Core Subject" /></label>
              <label>Topic<input value={draft.topic} onChange={(event) => setDraft((current) => ({ ...current, topic: event.target.value }))} /></label>
              <div className="two-column">
                <label>Type<select value={draft.type} onChange={(event) => setDraft((current) => ({ ...current, type: event.target.value as Question["type"] }))}><option value="MCQ">MCQ</option><option value="MSQ">MSQ</option><option value="NAT">NAT</option></select></label>
                <label>Marks<input type="number" step={0.5} min={1} value={draft.marks} onChange={(event) => setDraft((current) => ({ ...current, marks: Number(event.target.value) }))} /></label>
              </div>
              <label>Negative Marks<input type="number" step={0.01} min={0} value={draft.negativeMarks} onChange={(event) => setDraft((current) => ({ ...current, negativeMarks: Number(event.target.value) }))} /></label>
              <label>Options<textarea value={draft.options} onChange={(event) => setDraft((current) => ({ ...current, options: event.target.value }))} rows={4} placeholder="One option per line" /></label>
              <label>Correct Answer<input value={draft.answer} onChange={(event) => setDraft((current) => ({ ...current, answer: event.target.value }))} placeholder="MCQ: B | MSQ: A,C | NAT: 12" /></label>
              <div className="two-column">
                <label>
                  Question Image URL (optional)
                  <input
                    value={draft.imageUrl}
                    onChange={(event) => setDraft((current) => ({ ...current, imageUrl: event.target.value }))}
                    placeholder="https://..."
                  />
                </label>
                <label>
                  Upload Image
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleDraftImageUpload}
                    disabled={imageUploadBusy}
                  />
                  {imageUploadBusy ? <span className="muted">Uploading...</span> : null}
                </label>
              </div>
              {draft.imageUrl ? (
                <div className="image-preview">
                  <img src={draft.imageUrl} alt="Question preview" loading="lazy" />
                </div>
              ) : null}
              <button className="secondary-button" type="button" onClick={addManualQuestion}>Add Question</button>
            </div>
            <div className="list-stack">
              {manualQuestions.length === 0 ? (
                <div className="list-item">
                  <strong>No questions added yet.</strong>
                  <p>Add questions here to create the test.</p>
                </div>
              ) : (
                manualQuestions.map((question, index) => {
                  const isEditing = manualEditId === question.id && manualEditDraft;
                  return (
                    <div className="list-item" key={question.id}>
                      <div className="list-item-header">
                        <strong>Q{index + 1} | {question.type} | {question.section ?? form.subject} | {question.topic}</strong>
                        <div className="list-item-actions">
                          {!isEditing ? (
                            <button className="secondary-button" type="button" onClick={() => startManualEdit(question)}>Edit</button>
                          ) : null}
                          <button className="ghost-button" type="button" onClick={() => setManualQuestions((current) => current.filter((item) => item.id !== question.id))}>Remove</button>
                        </div>
                      </div>
                      {isEditing && manualEditDraft ? (
                        <div className="stack-form">
                          <label>Prompt<textarea value={manualEditDraft.prompt} onChange={(event) => updateManualEdit({ prompt: event.target.value })} rows={3} /></label>
                          <label>Topic<input value={manualEditDraft.topic} onChange={(event) => updateManualEdit({ topic: event.target.value })} /></label>
                          <div className="two-column">
                            <label>Type<select value={manualEditDraft.type} onChange={(event) => updateManualEdit({ type: event.target.value as Question["type"] })}><option value="MCQ">MCQ</option><option value="MSQ">MSQ</option><option value="NAT">NAT</option></select></label>
                            <label>Marks<input type="number" min={1} step={0.5} value={manualEditDraft.marks} onChange={(event) => updateManualEdit({ marks: Number(event.target.value) })} /></label>
                          </div>
                          <label>Negative Marks<input type="number" min={0} step={0.01} value={manualEditDraft.negativeMarks} onChange={(event) => updateManualEdit({ negativeMarks: Number(event.target.value) })} /></label>
                          <label>Options<textarea value={manualEditDraft.optionsText} onChange={(event) => updateManualEdit({ optionsText: event.target.value })} rows={4} placeholder="One option per line" /></label>
                          <label>Correct Answer<input value={manualEditDraft.answerText} onChange={(event) => updateManualEdit({ answerText: event.target.value })} placeholder="MCQ: B | MSQ: A,C | NAT: 12" /></label>
                          <div className="two-column">
                            <label>Image URL<input value={manualEditDraft.imageUrl} onChange={(event) => updateManualEdit({ imageUrl: event.target.value })} placeholder="https://..." /></label>
                            <label>Upload Image<input type="file" accept="image/*" onChange={handleManualEditImageUpload} disabled={manualEditImageBusy} />{manualEditImageBusy ? <span className="muted">Uploading...</span> : null}</label>
                          </div>
                          {manualEditDraft.imageUrl ? (
                            <div className="image-preview">
                              <img src={manualEditDraft.imageUrl} alt={`Question ${index + 1} preview`} loading="lazy" />
                            </div>
                          ) : null}
                          <div className="button-row">
                            <button className="primary-button" type="button" onClick={saveManualEdit}>Save Changes</button>
                            <button className="ghost-button" type="button" onClick={cancelManualEdit}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <>
                          {question.prompt ? <p><MathText text={question.prompt} /></p> : <p className="muted">Image-only question.</p>}
                          {question.imageUrl ? (
                            <div className="image-preview">
                              <img src={question.imageUrl} alt={`Question ${index + 1}`} loading="lazy" />
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="section-grid admin-grid motion-rise motion-delay-3">
        <article className="panel">
          <div className="panel-heading compact-heading"><h3>Series Commerce</h3><p>Create chargeable test series, set validity-based pricing, and choose which tests are included.</p></div>
          <form className="stack-form" onSubmit={createSeriesAction}>
            <label>Series Title<input value={seriesForm.title} onChange={(event) => setSeriesForm((current) => ({ ...current, title: event.target.value }))} required /></label>
            <label>Subject<select value={seriesForm.subject} onChange={(event) => setSeriesForm((current) => ({ ...current, subject: event.target.value }))}>{subjects.map((subject) => <option key={subject} value={subject}>{subject}</option>)}</select></label>
            <label>Description<textarea value={seriesForm.description} onChange={(event) => setSeriesForm((current) => ({ ...current, description: event.target.value }))} rows={3} required /></label>
            <label>Tags<input value={seriesForm.tags} onChange={(event) => setSeriesForm((current) => ({ ...current, tags: event.target.value }))} placeholder="compiler, premium, gate" /></label>
            <div className="check-grid">{tests.filter((test) => test.questions.length > 0).map((test) => <label className="toggle-card" key={test.id}><input type="checkbox" checked={seriesForm.testIds.includes(test.id)} onChange={() => setSeriesForm((current) => ({ ...current, testIds: current.testIds.includes(test.id) ? current.testIds.filter((item) => item !== test.id) : [...current.testIds, test.id] }))} /><span>{test.title}<small>{test.subject} | {test.questions.length} questions</small></span></label>)}</div>
            <div className="toggle-row"><label className="toggle-card"><input type="checkbox" checked={seriesForm.allowCoupons} onChange={(event) => setSeriesForm((current) => ({ ...current, allowCoupons: event.target.checked, couponRequired: event.target.checked ? current.couponRequired : false }))} /><span>Allow coupons</span></label><label className="toggle-card"><input type="checkbox" checked={seriesForm.couponRequired} onChange={(event) => setSeriesForm((current) => ({ ...current, allowCoupons: event.target.checked ? true : current.allowCoupons, couponRequired: event.target.checked }))} /><span>Coupon required for unlock</span></label><label className="toggle-card"><input type="checkbox" checked={seriesForm.marketplace} onChange={(event) => setSeriesForm((current) => ({ ...current, marketplace: event.target.checked }))} /><span>Marketplace ready</span></label></div>
            <div className="pricing-grid">{seriesForm.pricePlans.map((plan, index) => <label key={plan.id}>{plan.label}<input type="number" min={0} value={plan.price} onChange={(event) => setSeriesForm((current) => ({ ...current, pricePlans: current.pricePlans.map((item, planIndex) => planIndex === index ? { ...item, price: Number(event.target.value) } : item) }))} /></label>)}</div>
            <button className="primary-button" type="submit">Create Paid Series</button>
          </form>
          <div className="list-stack">{commerce.series.map((series) => <div className="feature-card" key={series.id}><div className="list-item-header"><div><strong>{series.title}</strong><p>{series.subject} | {series.testIds.length} tests | {series.isPublished ? "Published" : "Draft"}</p></div><button className="danger-button" type="button" onClick={() => void deleteSeriesAction(series.id, series.title)}>Delete Series</button></div><div className="badge-row">{series.couponRequired ? <span className="chip">Coupon required</span> : null}{series.pricePlans.map((plan) => <span className="chip" key={plan.id}>{plan.label}: Rs {plan.price}</span>)}</div></div>)}</div>
        </article>

        <article className="panel">
          <div className="panel-heading compact-heading"><h3>Coupons And Marketplace</h3><p>Generate coupon codes and review contributor listings before publishing them.</p></div>
          <form className="stack-form" onSubmit={createCouponAction}>
            <label>Coupon Code<input value={couponForm.code} onChange={(event) => setCouponForm((current) => ({ ...current, code: event.target.value.toUpperCase() }))} required /></label>
            <div className="two-column"><label>Type<select value={couponForm.type} onChange={(event) => setCouponForm((current) => ({ ...current, type: event.target.value as CouponFormState["type"] }))}><option value="percent">Percent</option><option value="fixed">Fixed Amount</option><option value="waive">Waive Full Price</option></select></label><label>Value<input type="number" min={0} value={couponForm.value} onChange={(event) => setCouponForm((current) => ({ ...current, value: Number(event.target.value) }))} /></label></div>
            <label>Max Uses<input type="number" min={1} value={couponForm.maxUses} onChange={(event) => setCouponForm((current) => ({ ...current, maxUses: Number(event.target.value) }))} /></label>
            <label>Expiry Date<input type="date" value={couponForm.expiresAt} onChange={(event) => setCouponForm((current) => ({ ...current, expiresAt: event.target.value }))} /></label>
            <div className="check-grid">{commerce.series.map((series) => <label className="toggle-card" key={series.id}><input type="checkbox" checked={couponForm.applicableSeriesIds.includes(series.id)} onChange={() => setCouponForm((current) => ({ ...current, applicableSeriesIds: current.applicableSeriesIds.includes(series.id) ? current.applicableSeriesIds.filter((item) => item !== series.id) : [...current.applicableSeriesIds, series.id] }))} /><span>{series.title}</span></label>)}</div>
            <button className="secondary-button" type="submit">Generate Coupon</button>
          </form>
          <div className="list-stack">{commerce.coupons.map((coupon) => <div className="feature-card" key={coupon.id}><strong>{coupon.code}</strong><p>{coupon.type} | Value {coupon.value} | Uses {coupon.usedCount}/{coupon.maxUses}</p></div>)}</div>
        </article>
      </section>

      <section className="section-grid admin-grid motion-rise motion-delay-3">
        <article className="panel">
          <div className="panel-heading compact-heading"><h3>Contributor Review</h3><p>Approve other educators who want to sell their series on Trinetra.</p></div>
          <div className="list-stack">{commerce.listings.length === 0 ? <div className="list-item"><strong>No contributor listings yet.</strong><p>Contributors will appear here for admin approval.</p></div> : commerce.listings.map((listing) => <div className="feature-card" key={listing.id}><div className="list-item-header"><div><strong>{listing.seriesTitle}</strong><p>{listing.contributorName} | {listing.revenueSharePercent}% share | {listing.status}</p></div><div className="list-item-actions"><button className="secondary-button" type="button" onClick={() => void reviewListingAction(listing.id, "approved")}>Approve</button><button className="danger-button" type="button" onClick={() => void reviewListingAction(listing.id, "rejected")}>Reject</button></div></div><p>{listing.headline}</p><label>Admin Note<textarea value={listingNotes[listing.id] ?? listing.adminNote ?? ""} onChange={(event) => setListingNotes((current) => ({ ...current, [listing.id]: event.target.value }))} rows={2} /></label></div>)}</div>
        </article>
        <article className="panel"><div className="panel-heading compact-heading"><h3>Payments Snapshot</h3><p>Purchased access stays tied to the same email that completed the purchase.</p></div><div className="list-stack">{commerce.purchases.length === 0 ? <div className="list-item"><strong>No purchases yet.</strong><p>Once students buy a series, payment records appear here with validity tracking.</p></div> : commerce.purchases.map((purchase) => <div className="feature-card" key={purchase.id}><strong>{purchase.accessEmail}</strong><p>Series: {commerce.series.find((series) => series.id === purchase.seriesId)?.title ?? purchase.seriesId}</p><p>Base Rs {purchase.basePrice} | Discount Rs {purchase.discountAmount} | Final Rs {purchase.finalPrice}</p></div>)}</div></article>
      </section>

      <section className="section-grid admin-grid motion-rise motion-delay-3">
        <article className="panel">
          <div className="panel-heading compact-heading">
            <h3>Feedback Inbox</h3>
            <p>Landing-page and live exam feedback appear here automatically.</p>
          </div>
          <div className="list-item-actions">
            <label className="toggle-card">
              <input
                type="checkbox"
                checked={commerce.feedbackEntries.length > 0 && commerce.feedbackEntries.every((entry) => selectedFeedback[entry.id])}
                onChange={(event) => toggleAllFeedback(event.target.checked)}
              />
              <span>Select All</span>
            </label>
            <button
              className="danger-button"
              type="button"
              onClick={() => deleteFeedbackEntries(Object.keys(selectedFeedback).filter((id) => selectedFeedback[id]))}
            >
              Delete Selected
            </button>
          </div>
          <div className="list-stack">
            {commerce.feedbackEntries.length === 0 ? (
              <div className="list-item">
                <strong>No feedback received yet.</strong>
                <p>Once someone submits the feedback form, it will appear here with role and rating.</p>
              </div>
            ) : (
              commerce.feedbackEntries.slice(0, 8).map((entry) => (
                <div className="feature-card" key={entry.id}>
                  <div className="list-item-header">
                    <div>
                      <strong>{entry.name}</strong>
                      <p>{entry.email} | {entry.role} | {entry.rating}/5 {entry.source === "exam" ? "| LIVE EXAM" : ""}</p>
                    </div>
                    <div className="list-item-actions">
                      <label className="toggle-card">
                        <input type="checkbox" checked={Boolean(selectedFeedback[entry.id])} onChange={() => toggleFeedbackSelection(entry.id)} />
                        <span>Select</span>
                      </label>
                      <button className="danger-button" type="button" onClick={() => deleteFeedbackEntries([entry.id])}>Delete</button>
                      <span className="chip">{formatAdminDateTime(entry.createdAt)}</span>
                    </div>
                  </div>
                  <p>{entry.message}</p>
                </div>
              ))
            )}
          </div>
        </article>
        <article className="panel">
          <div className="panel-heading compact-heading">
            <h3>Response Priorities</h3>
            <p>Use incoming feedback to sharpen login clarity, exam confidence, and result readability before the next rollout.</p>
          </div>
          <div className="impact-grid">
            <div className="impact-card">
              <strong>Login clarity</strong>
              <p>Watch for repeated comments around auth errors, account creation, or Google sign-in confusion.</p>
            </div>
            <div className="impact-card">
              <strong>Exam confidence</strong>
              <p>Track whether the timer, submission behavior, and secure exam experience feel trustworthy to students.</p>
            </div>
            <div className="impact-card">
              <strong>Result usefulness</strong>
              <p>Look for feedback on topic analysis, question review, and whether students clearly understand what to improve next.</p>
            </div>
          </div>
        </article>
      </section>

      <section className="section-grid admin-grid motion-rise motion-delay-3">
        <article className="panel">
          <div className="panel-heading compact-heading">
            <h3>Community Snapshot</h3>
            <p>Track total enrollments and see which students are actively inside an exam window right now.</p>
          </div>
          <div className="stats-grid">
            <div className="mini-stat">
              <strong>{commerce.users.filter((user) => user.role === "student").length}</strong>
              <span>Students</span>
            </div>
            <div className="mini-stat">
              <strong>{commerce.users.filter((user) => user.role === "contributor").length}</strong>
              <span>Contributors</span>
            </div>
            <div className="mini-stat">
              <strong>{commerce.enrollments.length}</strong>
              <span>Total enrollments</span>
            </div>
            <div className="mini-stat">
              <strong>{commerce.liveExamSessions.length}</strong>
              <span>Live exams now</span>
            </div>
          </div>
          <div className="list-stack">
            {commerce.liveExamSessions.length === 0 ? (
              <div className="list-item">
                <strong>No student is live in an exam right now.</strong>
                <p>The count updates automatically while active attempts are in progress.</p>
              </div>
            ) : (
              commerce.liveExamSessions.map((session) => (
                <div className="feature-card" key={session.id}>
                  <strong>{session.studentName}</strong>
                  <p>{session.email} | {session.year}</p>
                  <p>{session.testTitle} | {session.subject}</p>
                  <p>Started: {formatAdminDateTime(session.startedAt)} | Last heartbeat: {formatAdminDateTime(session.lastSeenAt)}</p>
                </div>
              ))
            )}
          </div>
        </article>
        <article className="panel">
          <div className="panel-heading compact-heading">
            <h3>LIVE EXAM Monitoring</h3>
            <p>Realtime view of active live exam sessions.</p>
          </div>
          <div className="stats-grid">
            <div className="mini-stat">
              <strong>{liveExamSessions.length}</strong>
              <span>Active sessions</span>
            </div>
          </div>
          <div className="list-stack">
            {liveExamSessions.length === 0 ? (
              <div className="list-item">
                <strong>No live exam sessions right now.</strong>
                <p>Once students start the exam, they will appear here in realtime.</p>
              </div>
            ) : (
              liveExamSessions.map((session) => (
                <div className="feature-card" key={session.session_id}>
                  <strong>{session.student_name}</strong>
                  <p>{session.roll_number} | {session.exam_id}</p>
                  <p>Started: {formatAdminDateTime(session.started_at)} | Last activity: {formatAdminDateTime(session.last_activity)}</p>
                  <p>Violations: {session.violation_count} | Answered: {session.answered_count}</p>
                </div>
              ))
            )}
          </div>
        </article>
      </section>


      <section className="panel motion-rise motion-delay-3">
        <div className="panel-heading compact-heading">
          <div>
            <h3>Managed Tests</h3>
            <p>Open review mode to edit questions, topics, and notes before students attempt the test.</p>
          </div>
          <div className="list-item-actions">
            <label className="toggle-card">
              <input
                type="checkbox"
                checked={tests.length > 0 && tests.every((test) => selectedManagedTests[test.id])}
                onChange={(event) => toggleAllManagedTests(event.target.checked)}
              />
              <span>Select All</span>
            </label>
            <button className="secondary-button" type="button" onClick={syncSelectedManagedTests} disabled={supabaseSyncBusy}>
              {supabaseSyncBusy ? "Syncing..." : "Sync Selected to LIVE EXAM"}
            </button>
          </div>
        </div>
        <div className="list-stack">{tests.map((test) => {
          const isReviewing = reviewDraft?.testId === test.id;
          return <div className="list-item" key={test.id}><div className="list-item-header"><div><strong>{test.title}</strong><p>{test.subject} | {test.durationMinutes} minutes | {test.questions.length} questions</p></div><div className="list-item-actions"><label className="toggle-card"><input type="checkbox" checked={Boolean(selectedManagedTests[test.id])} onChange={() => toggleManagedTestSelection(test.id)} /><span>Select</span></label><a className="secondary-button" href={`/api/admin/exam/export-xlsx?examId=${test.id}`}>Export XLSX</a><button className="secondary-button" type="button" onClick={() => void publishResults(test.id)}>Publish Results</button><button className="ghost-button" type="button" onClick={() => startReview(test)}>{isReviewing ? "Reviewing" : "Review Questions"}</button><button className="danger-button" type="button" onClick={() => void deleteTestAction(test.id, test.title)}>Delete Test</button></div></div><div className="badge-row"><span className="chip">{test.gateSyllabusOnly ? "GATE only" : "Mixed syllabus"}</span><span className="chip">Submission: {test.submissionPolicy}</span>{test.availabilityYears.map((year) => <span className="chip" key={`${test.id}-${year}`}>{year}</span>)}</div><p>{test.notes}</p>{isReviewing && reviewDraft ? <div className="panel panel-inset page-stack"><div className="panel-heading compact-heading"><div><h3>Review And Update</h3><p>Edit questions and notes before students attempt the final version.</p></div><div className="list-item-actions"><button className="secondary-button" type="button" onClick={addReviewQuestion}>Add Question</button><button className="primary-button" type="button" onClick={() => void saveReview()} disabled={savingReview}>{savingReview ? "Saving..." : "Save Review"}</button></div></div><div className="page-stack review-editor-panel"><label>Test Notes<textarea value={reviewDraft.notes} onChange={(event) => setReviewDraft((current) => current ? { ...current, notes: event.target.value } : current)} rows={3} /></label><div className="list-stack">{reviewDraft.questions.map((question, index) => <div className="feature-card" key={question.id}><div className="list-item-header"><strong>Q{index + 1}</strong><button className="ghost-button" type="button" onClick={() => removeReviewQuestion(index)}>Remove</button></div><div className="stack-form"><label>Prompt<textarea value={question.prompt} onChange={(event) => updateReviewQuestion(index, { prompt: event.target.value })} rows={3} /></label><label>Topic<input value={question.topic} onChange={(event) => updateReviewQuestion(index, { topic: event.target.value })} /></label><div className="two-column"><label>Type<select value={question.type} onChange={(event) => updateReviewQuestion(index, { type: event.target.value as Question["type"] })}><option value="MCQ">MCQ</option><option value="MSQ">MSQ</option><option value="NAT">NAT</option></select></label><label>Marks<input type="number" min={1} step={0.5} value={question.marks} onChange={(event) => updateReviewQuestion(index, { marks: Number(event.target.value) })} /></label></div><label>Negative Marks<input type="number" min={0} step={0.01} value={question.negativeMarks} onChange={(event) => updateReviewQuestion(index, { negativeMarks: Number(event.target.value) })} /></label><label>Options<textarea value={question.optionsText} onChange={(event) => updateReviewQuestion(index, { optionsText: event.target.value })} rows={4} placeholder="One option per line" /></label><label>Correct Answer<input value={question.answerText} onChange={(event) => updateReviewQuestion(index, { answerText: event.target.value })} placeholder="MCQ: B | MSQ: A,C | NAT: 12" /></label><div className="two-column"><label>Image URL<input value={question.imageUrl} onChange={(event) => updateReviewQuestion(index, { imageUrl: event.target.value })} placeholder="https://..." /></label><label>Upload Image<input type="file" accept="image/*" onChange={(event) => handleReviewImageUpload(index, event)} disabled={reviewImageUploadId === question.id} />{reviewImageUploadId === question.id ? <span className="muted">Uploading...</span> : null}</label></div>{question.imageUrl ? <div className="image-preview"><img src={question.imageUrl} alt={`Question ${index + 1} preview`} loading="lazy" /></div> : null}</div></div>)}</div></div></div> : null}</div>;
        })}</div>
      </section>

      <section className="panel motion-rise motion-delay-3">
        <div className="panel-heading compact-heading">
          <div>
            <h3>LIVE EXAM</h3>
            <p>These exams power the /exam/[id] links shared with students.</p>
          </div>
          <div className="list-item-actions">
            <button className="secondary-button" type="button" onClick={syncExistingTestsToSupabase} disabled={supabaseSyncBusy}>
              {supabaseSyncBusy ? "Syncing..." : "Sync Existing Tests"}
            </button>
          </div>
        </div>
        <div className="list-stack">
          {supabaseExams.length === 0 ? (
            <div className="list-item">
              <strong>No LIVE EXAMS yet.</strong>
              <p>Import a JSON file or sync existing tests to create live exams.</p>
            </div>
          ) : (
            supabaseExams.map((exam) => (
                <div className="list-item" key={exam.id}>
                  <div className="list-item-header">
                    <div>
                      <strong>{exam.title}</strong>
                      <p>{exam.id} | {exam.total_questions} questions | {exam.duration_minutes} minutes</p>
                      {exam.scheduled_start_at ? <p>Scheduled: {formatAdminDateTime(exam.scheduled_start_at)}</p> : null}
                    </div>
                  <div className="list-item-actions">
                    {exam.is_active ? (
                      <button className="ghost-button" type="button" onClick={() => copyExamLink(exam.id)}>Copy Exam Link</button>
                    ) : (
                      <button className="ghost-button" type="button" disabled title="Activate this LIVE EXAM to get the shareable link.">Copy Exam Link</button>
                    )}
                    <a className="secondary-button" href={`/api/admin/exam/export-xlsx?examId=${exam.id}`}>Export XLSX</a>
                    <button className="secondary-button" type="button" onClick={() => void publishResults(exam.id)}>Publish Results</button>
                    <button className="danger-button" type="button" onClick={() => deleteLiveExam(exam.id)}>Remove</button>
                  </div>
                </div>
                <div className="badge-row">
                  <span className="chip">Marks: {exam.total_marks}</span>
                  <span className="chip">{exam.is_active ? "Active" : "Inactive"}</span>
                </div>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function toReviewQuestionDraft(question: Question): ReviewQuestionDraft {
  return {
    id: question.id,
    prompt: question.prompt,
    topic: question.topic,
    type: question.type,
    marks: question.marks,
    negativeMarks: question.negativeMarks,
    optionsText: question.options?.join("\n") ?? "",
    answerText: Array.isArray(question.answer) ? question.answer.join(",") : question.answer,
    imageUrl: question.imageUrl ?? ""
  };
}

function fromReviewQuestionDraft(question: ReviewQuestionDraft): Question {
  const options = question.optionsText.split("\n").map((item) => item.trim()).filter(Boolean);
  const normalizedAnswer = question.type === "MSQ"
    ? question.answerText.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean)
    : question.type === "NAT"
      ? question.answerText.trim()
      : question.answerText.trim().toUpperCase();
  return {
    id: question.id,
    prompt: question.prompt.trim(),
    topic: question.topic.trim(),
    type: question.type,
    marks: Number(question.marks),
    negativeMarks: question.type === "MCQ" ? Number(question.negativeMarks) : 0,
    options: question.type === "NAT" ? undefined : options,
    answer: normalizedAnswer,
    imageUrl: question.imageUrl?.trim() || undefined
  };
}

function createEmptyReviewQuestion(): ReviewQuestionDraft {
  return {
    id: `review-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    prompt: "",
    topic: "",
    type: "MCQ",
    marks: 2,
    negativeMarks: 0.67,
    optionsText: "",
    answerText: "",
    imageUrl: ""
  };
}
function formatAdminDateTime(value: string) {
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function resolveAlertTone(message: string) {
  const normalized = message.toLowerCase();
  return normalized.includes("invalid") || normalized.includes("unable") || normalized.includes("required") || normalized.includes("error")
    ? "alert-error"
    : "alert-success";
}
