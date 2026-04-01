import { randomUUID, webcrypto } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseClient";

export type ExamConfig = {
  id: string;
  title: string;
  description: string | null;
  total_questions: number;
  duration_minutes: number;
  total_marks: number;
  marks_per_correct: number;
  marks_per_wrong: number;
  marks_per_unattempted: number;
  enable_shuffling: boolean;
  max_violations: number;
  fullscreen_required: boolean;
  calculator_enabled: boolean;
  is_active: boolean;
  scheduled_start_at?: string | null;
  feedback_enabled?: boolean;
  feedback_mandatory?: boolean;
  feedback_template?: Record<string, unknown> | null;
  unsaved_answer_warning?: boolean;
};

export type ExamQuestionRow = {
  id: number;
  question_text: string;
  question_type: "mcq" | "msq" | "numerical";
  option_a: string | null;
  option_b: string | null;
  option_c: string | null;
  option_d: string | null;
  marks: number;
  subject: string | null;
  topic: string | null;
  image_url: string | null;
};

type QuestionMappingRow = {
  original_question_id: number;
  shuffled_position: number;
  option_order?: string[] | null;
};

export type ExamSessionRow = {
  id: string;
  student_id: string;
  exam_id: string;
  session_token: string;
  status: "active" | "completed" | "auto_submitted" | "expired";
  submission_type: string | null;
  violation_count: number;
  max_violations: number;
  started_at: string | null;
  submitted_at: string | null;
  last_activity: string;
  allocated_duration: number | null;
  re_entry_allowed?: boolean | null;
  re_entry_count?: number | null;
  re_entry_reason?: string | null;
  re_entry_granted_by?: string | null;
  re_entry_granted_at?: string | null;
  re_entry_type?: string | null;
  time_override_minutes?: number | null;
};

export async function fetchExam(examId: string) {
  const { data, error } = await supabaseAdmin
    .from("exams")
    .select(
      [
        "id",
        "title",
        "description",
        "total_questions",
        "duration_minutes",
        "total_marks",
        "marks_per_correct",
        "marks_per_wrong",
        "marks_per_unattempted",
        "enable_shuffling",
        "max_violations",
        "fullscreen_required",
        "calculator_enabled",
        "is_active",
        "scheduled_start_at",
        "feedback_enabled",
        "feedback_mandatory",
        "feedback_template",
        "unsaved_answer_warning"
      ].join(", ")
    )
    .eq("id", examId)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Exam not found.");
  }
  return data as unknown as ExamConfig;
}


export async function fetchQuestions(examId: string) {
  const { data, error } = await supabaseAdmin
    .from("questions")
    .select("id, question_text, question_type, option_a, option_b, option_c, option_d, marks, subject, topic, image_url")
    .eq("exam_id", examId)
    .order("id", { ascending: true });
  if (error) {
    throw new Error(error.message);
  }
  return (data ?? []) as ExamQuestionRow[];
}

export async function fetchStudentByRoll(rollNumber: string) {
  const { data, error } = await supabaseAdmin
    .from("students")
    .select("*")
    .eq("roll_number", rollNumber)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data ?? null;
}

export async function upsertStudent(payload: {
  name: string;
  rollNumber: string;
  email: string;
  branch: string;
  section: string;
}) {
  const { data, error } = await supabaseAdmin
    .from("students")
    .upsert(
      {
        name: payload.name,
        roll_number: payload.rollNumber,
        email: payload.email,
        branch: payload.branch,
        section: payload.section
      },
      { onConflict: "roll_number" }
    )
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "Unable to create student.");
  }
  return data as { id: string };
}

export async function fetchSessionByToken(token: string) {
  const { data, error } = await supabaseAdmin
    .from("exam_sessions")
    .select("*")
    .eq("session_token", token)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data as ExamSessionRow | null;
}

export async function fetchStudent(studentId: string) {
  const { data, error } = await supabaseAdmin.from("students").select("*").eq("id", studentId).single();
  if (error || !data) {
    throw new Error(error?.message ?? "Student not found.");
  }
  return data;
}

export async function createSession(payload: {
  studentId: string;
  examId: string;
  durationMinutes: number;
  maxViolations: number;
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const sessionToken = randomUUID();
  const sessionId = randomUUID();
  const { error } = await supabaseAdmin.from("exam_sessions").insert({
    id: sessionId,
    student_id: payload.studentId,
    exam_id: payload.examId,
    session_token: sessionToken,
    status: "active",
    submission_type: null,
    violation_count: 0,
    max_violations: Math.max(payload.maxViolations, 3),
    started_at: null,
    submitted_at: null,
    last_activity: new Date().toISOString(),
    allocated_duration: payload.durationMinutes,
    ip_address: payload.ipAddress ?? null,
    user_agent: payload.userAgent ?? null
  });
  if (error) {
    throw new Error(error.message);
  }
  return { sessionId, sessionToken };
}

export async function updateSessionStart(sessionId: string) {
  const now = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("exam_sessions")
    .update({ started_at: now, last_activity: now })
    .eq("id", sessionId)
    .select("*")
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "Unable to start session.");
  }
  return data as ExamSessionRow;
}

export async function updateSessionStatus(sessionId: string, status: string, submissionType: string | null) {
  const { error } = await supabaseAdmin
    .from("exam_sessions")
    .update({ status, submission_type: submissionType, submitted_at: new Date().toISOString() })
    .eq("id", sessionId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function clearSessionData(sessionId: string) {
  const tables = ["student_responses", "student_question_mapping", "exam_results", "feedback"] as const;
  for (const table of tables) {
    const { error } = await supabaseAdmin.from(table).delete().eq("session_id", sessionId);
    if (error) {
      throw new Error(error.message);
    }
  }
}

export async function grantSessionReentry(payload: {
  sessionId: string;
  mode: "reset" | "resume";
  reason?: string;
  grantedBy?: string;
  timeOverrideMinutes?: number | null;
}) {
  const { error } = await supabaseAdmin
    .from("exam_sessions")
    .update({
      re_entry_allowed: true,
      re_entry_type: payload.mode,
      re_entry_reason: payload.reason ?? null,
      re_entry_granted_by: payload.grantedBy ?? null,
      re_entry_granted_at: new Date().toISOString(),
      time_override_minutes: payload.timeOverrideMinutes ?? null
    })
    .eq("id", payload.sessionId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function activateReentrySession(payload: {
  sessionId: string;
  allocatedMinutes: number;
  resetAnswers: boolean;
  nextReentryCount: number;
}) {
  if (payload.resetAnswers) {
    await clearSessionData(payload.sessionId);
  }
  const { error } = await supabaseAdmin
    .from("exam_sessions")
    .update({
      status: "active",
      submission_type: null,
      submitted_at: null,
      started_at: null,
      violation_count: 0,
      allocated_duration: payload.allocatedMinutes,
      re_entry_allowed: false,
      re_entry_count: payload.nextReentryCount
    })
    .eq("id", payload.sessionId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateViolationCount(sessionId: string, count: number) {
  const { error } = await supabaseAdmin.from("exam_sessions").update({ violation_count: count }).eq("id", sessionId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function updateSessionMaxViolations(sessionId: string, maxViolations: number) {
  const { error } = await supabaseAdmin
    .from("exam_sessions")
    .update({ max_violations: maxViolations })
    .eq("id", sessionId);
  if (error) {
    throw new Error(error.message);
  }
}

export async function insertViolation(payload: {
  sessionId: string;
  violationType: string;
  violationCount: number;
  actionTaken: string;
  questionNumber?: number | null;
  metadata?: Record<string, unknown>;
}) {
  const { error } = await supabaseAdmin.from("violation_logs").insert({
    session_id: payload.sessionId,
    violation_type: payload.violationType,
    violation_count: payload.violationCount,
    action_taken: payload.actionTaken,
    question_number: payload.questionNumber ?? null,
    metadata: payload.metadata ?? null
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function insertAuditLog(payload: {
  studentId?: string | null;
  sessionId?: string | null;
  actionType: string;
  actionDetails?: Record<string, unknown> | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  success?: boolean;
  errorMessage?: string | null;
}) {
  const { error } = await supabaseAdmin.from("audit_log").insert({
    student_id: payload.studentId ?? null,
    session_id: payload.sessionId ?? null,
    action_type: payload.actionType,
    action_details: payload.actionDetails ?? null,
    ip_address: payload.ipAddress ?? null,
    user_agent: payload.userAgent ?? null,
    success: payload.success ?? true,
    error_message: payload.errorMessage ?? null
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function getMappings(sessionId: string): Promise<QuestionMappingRow[]> {
  const { data, error } = await supabaseAdmin
    .from("student_question_mapping")
    .select("original_question_id, shuffled_position, option_order")
    .eq("session_id", sessionId)
    .order("shuffled_position", { ascending: true });
  if (error) {
    if (error.message.includes("option_order")) {
      const fallback = await supabaseAdmin
        .from("student_question_mapping")
        .select("original_question_id, shuffled_position")
        .eq("session_id", sessionId)
        .order("shuffled_position", { ascending: true });
      if (fallback.error) {
        throw new Error(fallback.error.message);
      }
      return (fallback.data ?? []) as QuestionMappingRow[];
    }
    throw new Error(error.message);
  }
  return (data ?? []) as QuestionMappingRow[];
}

export async function upsertResponses(sessionId: string, responses: Array<{
  questionId: number;
  selectedOption: string | null;
  markedForReview: boolean;
  timeSpent: number;
  firstVisitedAt?: string | null;
  answerChangeCount?: number;
}>) {
  if (!responses.length) {
    return;
  }
  const { error } = await supabaseAdmin.from("student_responses").upsert(
    responses.map((item) => ({
      session_id: sessionId,
      question_id: item.questionId,
      selected_option: item.selectedOption,
      marked_for_review: item.markedForReview,
      time_spent: item.timeSpent,
      first_visited_at: item.firstVisitedAt ?? null,
      answer_change_count: item.answerChangeCount ?? 0,
      last_modified_at: new Date().toISOString()
    })),
    { onConflict: "session_id,question_id" }
  );
  if (error) {
    throw new Error(error.message);
  }
}

export async function calculateResult(sessionId: string) {
  const { data, error } = await supabaseAdmin.rpc("calculate_exam_result", { p_session_id: sessionId });
  if (error) {
    throw new Error(error.message);
  }
  return data as Array<{ correct_count: number; wrong_count: number; attempted_count: number; score: number }>;
}

export async function upsertExamResult(payload: {
  sessionId: string;
  studentId: string;
  examId: string;
  totalQuestions: number;
  attempted: number;
  unattempted: number;
  correct: number;
  wrong: number;
  markedForReviewCount?: number;
  marksObtained: number;
  totalMarksPossible: number;
  percentage: number;
  totalTimeTaken: number;
  averageTimePerQuestion: number;
}) {
  const { error } = await supabaseAdmin.from("exam_results").upsert(
    {
      session_id: payload.sessionId,
      student_id: payload.studentId,
      exam_id: payload.examId,
      total_questions: payload.totalQuestions,
      attempted: payload.attempted,
      unattempted: payload.unattempted,
      correct: payload.correct,
      wrong: payload.wrong,
      marked_for_review_count: payload.markedForReviewCount ?? 0,
      total_marks_possible: payload.totalMarksPossible,
      marks_obtained: payload.marksObtained,
      percentage: payload.percentage,
      total_time_taken: payload.totalTimeTaken,
      average_time_per_question: payload.averageTimePerQuestion,
      result_status: "calculated",
      calculated_at: new Date().toISOString()
    },
    { onConflict: "session_id" }
  );
  if (error) {
    throw new Error(error.message);
  }
}

function shuffleArray<T>(items: T[]) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const rand = webcrypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
    const j = Math.floor(rand * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function shuffleQuestions(questions: ExamQuestionRow[]) {
  return shuffleArray(questions);
}

export function shuffleQuestionsBySection(questions: ExamQuestionRow[]) {
  const sectionOrder: string[] = [];
  const groups = new Map<string, ExamQuestionRow[]>();
  for (const question of questions) {
    const section = question.subject?.trim() || "General";
    if (!groups.has(section)) {
      groups.set(section, []);
      sectionOrder.push(section);
    }
    groups.get(section)?.push(question);
  }
  const shuffled: ExamQuestionRow[] = [];
  for (const section of sectionOrder) {
    const items = groups.get(section) ?? [];
    shuffled.push(...shuffleArray(items));
  }
  return shuffled;
}

export function buildOptionOrder(question: ExamQuestionRow) {
  if (question.question_type === "numerical") {
    return null;
  }
  const letters: string[] = [];
  if (question.option_a) letters.push("A");
  if (question.option_b) letters.push("B");
  if (question.option_c) letters.push("C");
  if (question.option_d) letters.push("D");
  if (letters.length <= 1) {
    return null;
  }
  return shuffleArray(letters);
}

export function applyOptionOrder(question: ExamQuestionRow, optionOrder?: string[] | null) {
  if (!optionOrder || optionOrder.length === 0) {
    return question;
  }
  const optionMap: Record<string, string | null> = {
    A: question.option_a,
    B: question.option_b,
    C: question.option_c,
    D: question.option_d
  };
  const [first, second, third, fourth] = optionOrder;
  return {
    ...question,
    option_a: optionMap[first] ?? null,
    option_b: optionMap[second] ?? null,
    option_c: optionMap[third] ?? null,
    option_d: optionMap[fourth] ?? null
  };
}

export function mapSelectedOption(selectedOption: string | null, optionOrder?: string[] | null) {
  if (!selectedOption || !optionOrder || optionOrder.length === 0) {
    return selectedOption;
  }
  const trimmed = selectedOption.trim();
  if (!/^[A-D](?:\s*,\s*[A-D])*$/.test(trimmed)) {
    return selectedOption;
  }
  const parts = trimmed.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
  const mapped = parts.map((letter) => {
    const index = letter.charCodeAt(0) - 65;
    return optionOrder[index] ?? letter;
  });
  const unique = Array.from(new Set(mapped));
  return unique.sort().join(",");
}

export function mapSelectedOptionToDisplay(selectedOption: string | null, optionOrder?: string[] | null) {
  if (!selectedOption || !optionOrder || optionOrder.length === 0) {
    return selectedOption;
  }
  const trimmed = selectedOption.trim();
  if (!/^[A-D](?:\s*,\s*[A-D])*$/.test(trimmed)) {
    return selectedOption;
  }
  const parts = trimmed.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean);
  const mapped = parts.map((letter) => {
    const index = optionOrder.indexOf(letter);
    return index === -1 ? letter : String.fromCharCode(65 + index);
  });
  const unique = Array.from(new Set(mapped));
  return unique.sort().join(",");
}

export function buildSignature(questionIds: number[]) {
  return questionIds.slice(0, 5).join("-");
}

export async function storeShuffleMapping(
  sessionId: string,
  mappings: Array<{ questionId: number; optionOrder?: string[] | null }>
) {
  const rows = mappings.map((mapping, index) => ({
    session_id: sessionId,
    original_question_id: mapping.questionId,
    shuffled_position: index + 1,
    option_order: mapping.optionOrder ?? null
  }));
  const { error } = await supabaseAdmin.from("student_question_mapping").insert(rows);
  if (error) {
    if (error.message.includes("option_order")) {
      const fallbackRows = rows.map(({ option_order, ...rest }) => rest);
      const fallback = await supabaseAdmin.from("student_question_mapping").insert(fallbackRows);
      if (fallback.error) {
        throw new Error(fallback.error.message);
      }
      return;
    }
    throw new Error(error.message);
  }
}

type ImportQuestion = {
  type: "MCQ" | "MSQ" | "NAT";
  prompt: string;
  topic: string;
  section?: string;
  marks: number;
  negativeMarks?: number;
  options?: string[];
  answer: string | string[];
  imageUrl?: string;
};

export type ImportExamPayload = {
  examId?: string;
  title: string;
  subject: string;
  durationMinutes: number;
  scheduledStart?: string;
  notes?: string;
  questions: ImportQuestion[];
  maxViolations?: number;
  fullscreenRequired?: boolean;
  calculatorEnabled?: boolean;
  enableShuffling?: boolean;
  feedbackEnabled?: boolean;
  feedbackMandatory?: boolean;
  feedbackTemplate?: Record<string, unknown> | null;
  unsavedAnswerWarning?: boolean;
};

type ExamInsertResult = {
  examId: string;
  title: string;
  totalQuestions: number;
};

export async function upsertExamWithQuestions(payload: ImportExamPayload): Promise<ExamInsertResult> {
  if (!payload.questions.length) {
    throw new Error("No questions provided.");
  }

  const examId = payload.examId ?? buildExamId(payload.title);
  const totalQuestions = payload.questions.length;
  const totalMarks = payload.questions.reduce((sum, question) => sum + (Number.isFinite(question.marks) ? Number(question.marks) : 0), 0);
  const description = payload.notes?.trim() || "Imported from JSON.";

  const scheduledStart = payload.scheduledStart ? new Date(payload.scheduledStart).toISOString() : null;
  const examRow = {
    id: examId,
    title: payload.title.trim(),
    description,
    total_questions: totalQuestions,
    duration_minutes: Math.max(10, Math.round(payload.durationMinutes)),
    total_marks: totalMarks,
    marks_per_correct: 4,
    marks_per_wrong: -1,
    marks_per_unattempted: 0,
    enable_shuffling: payload.enableShuffling ?? true,
    max_violations: payload.maxViolations ?? 3,
    fullscreen_required: payload.fullscreenRequired ?? true,
    calculator_enabled: payload.calculatorEnabled ?? true,
    is_active: true,
    scheduled_start_at: scheduledStart,
    exit_password: null,
    feedback_enabled: payload.feedbackEnabled ?? true,
    feedback_mandatory: payload.feedbackMandatory ?? false,
    feedback_template: payload.feedbackTemplate ?? null,
    unsaved_answer_warning: payload.unsavedAnswerWarning ?? true
  };

  const insertResult = await supabaseAdmin.from("exams").insert(examRow);
  let examError = insertResult.error ?? null;

  if (examError && examError.message.includes("scheduled_start_at")) {
    const { scheduled_start_at, ...fallbackRow } = examRow;
    const retry = await supabaseAdmin.from("exams").insert(fallbackRow);
    examError = retry.error ?? null;
  }

  if (examError && examError.code === "23505") {
    const { id, ...updateRow } = examRow;
    const updateResult = await supabaseAdmin.from("exams").update(updateRow).eq("id", examId);
    examError = updateResult.error ?? null;

    if (examError && examError.message.includes("scheduled_start_at")) {
      const { scheduled_start_at, ...fallbackUpdate } = updateRow;
      const retry = await supabaseAdmin.from("exams").update(fallbackUpdate).eq("id", examId);
      examError = retry.error ?? null;
    }
  }

  if (examError) {
    throw new Error(examError.message);
  }

  const { error: deleteError } = await supabaseAdmin.from("questions").delete().eq("exam_id", examId);
  if (deleteError) {
    throw new Error(deleteError.message);
  }

  const questionRows = payload.questions.map((question) => {
    const options = question.options ?? [];
    return {
      exam_id: examId,
      question_text: question.prompt.trim(),
      question_type: mapQuestionType(question.type),
      option_a: options[0] ?? null,
      option_b: options[1] ?? null,
      option_c: options[2] ?? null,
      option_d: options[3] ?? null,
      correct_option: normalizeCorrectOption(question.answer),
      difficulty: null,
      subject: question.section?.trim() || payload.subject,
      topic: question.topic?.trim() || null,
      marks: Number.isFinite(question.marks) ? Number(question.marks) : 1,
      negative_marks: Number.isFinite(question.negativeMarks) ? Number(question.negativeMarks) : 0,
      image_url: question.imageUrl?.trim() || null
    };
  });

  const { error: questionError } = await supabaseAdmin.from("questions").insert(questionRows);
  if (questionError) {
    throw new Error(questionError.message);
  }

  return { examId, title: payload.title, totalQuestions };
}

function mapQuestionType(value: ImportQuestion["type"]) {
  if (value === "MSQ") return "msq";
  if (value === "NAT") return "numerical";
  return "mcq";
}

function normalizeCorrectOption(answer: ImportQuestion["answer"]) {
  if (Array.isArray(answer)) {
    return answer.map((item) => String(item).trim().toUpperCase()).filter(Boolean).sort().join(",");
  }
  return String(answer ?? "").trim();
}

function buildExamId(title: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const suffix = Math.random().toString(36).slice(2, 6);
  return `${base || "exam"}-${suffix}`;
}
