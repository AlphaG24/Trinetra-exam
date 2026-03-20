const { Client } = require("pg");
const { createClient } = require("@supabase/supabase-js");
const crypto = require("node:crypto");

const OLD_DATABASE_URL = process.env.OLD_DATABASE_URL;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const BATCH_SIZE = 100;

if (!OLD_DATABASE_URL) {
  throw new Error("OLD_DATABASE_URL is required.");
}
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_KEY are required.");
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { headers: { "x-application-name": "Trinetra Migration" } }
});

function chunk(array, size) {
  const result = [];
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size));
  }
  return result;
}

function sumMarks(questions) {
  return (questions ?? []).reduce((sum, question) => sum + Number(question.marks ?? 0), 0);
}

function normalizeQuestionType(type) {
  if (type === "MSQ") return "msq";
  if (type === "NAT") return "numerical";
  return "mcq";
}

function extractOptions(question) {
  const options = Array.isArray(question.options) ? question.options : [];
  return {
    option_a: options[0] ?? null,
    option_b: options[1] ?? null,
    option_c: options[2] ?? null,
    option_d: options[3] ?? null
  };
}

async function fetchLegacyState() {
  const client = new Client({ connectionString: OLD_DATABASE_URL });
  await client.connect();
  const result = await client.query("SELECT data FROM trinetra_state WHERE id = 1");
  await client.end();
  return result.rows[0]?.data ?? {};
}

async function upsertStudents(registrations) {
  const unique = new Map();
  registrations.forEach((reg) => {
    if (!unique.has(reg.rollNumber)) {
      unique.set(reg.rollNumber, {
        name: reg.fullName,
        roll_number: reg.rollNumber,
        email: reg.email,
        branch: reg.branch,
        section: reg.section,
        registered_at: reg.createdAt ?? new Date().toISOString()
      });
    }
  });

  const records = Array.from(unique.values());
  for (const batch of chunk(records, BATCH_SIZE)) {
    const { error } = await supabase.from("students").upsert(batch, { onConflict: "roll_number" });
    if (error) throw error;
  }

  const rollNumbers = Array.from(unique.keys());
  const rollToId = new Map();
  for (const batch of chunk(rollNumbers, BATCH_SIZE)) {
    const { data, error } = await supabase.from("students").select("id, roll_number").in("roll_number", batch);
    if (error) throw error;
    data.forEach((row) => rollToId.set(row.roll_number, row.id));
  }
  return rollToId;
}

async function upsertExams(tests) {
  const records = tests.map((test) => ({
    id: test.id,
    title: test.title,
    description: test.notes ?? null,
    total_questions: test.questions.length,
    duration_minutes: Number(test.durationMinutes ?? 60),
    total_marks: sumMarks(test.questions),
    marks_per_correct: 4.0,
    marks_per_wrong: -1.0,
    marks_per_unattempted: 0.0,
    enable_shuffling: true,
    max_violations: 1,
    fullscreen_required: true,
    calculator_enabled: true,
    is_active: true,
    created_at: test.createdAt ?? new Date().toISOString()
  }));

  for (const batch of chunk(records, BATCH_SIZE)) {
    const { error } = await supabase.from("exams").upsert(batch, { onConflict: "id" });
    if (error) throw error;
  }
}

async function insertQuestions(tests) {
  const questionMap = new Map();
  for (const test of tests) {
    for (const question of test.questions) {
      const payload = {
        exam_id: test.id,
        question_text: question.prompt,
        question_type: normalizeQuestionType(question.type),
        correct_option: Array.isArray(question.answer) ? question.answer.join(",") : String(question.answer ?? ""),
        difficulty: "medium",
        subject: test.subject ?? null,
        topic: question.topic ?? null,
        marks: Number(question.marks ?? 4),
        image_url: null,
        created_at: test.createdAt ?? new Date().toISOString(),
        ...extractOptions(question)
      };
      const { data, error } = await supabase.from("questions").insert(payload).select("id");
      if (error) throw error;
      const newId = data?.[0]?.id;
      if (newId) {
        questionMap.set(`${test.id}:${question.id}`, newId);
      }
    }
  }
  return questionMap;
}

async function insertExamSessions(registrations, rollToId, tests) {
  const sessionMap = new Map();
  const testDuration = new Map(tests.map((test) => [test.id, Number(test.durationMinutes ?? 60)]));

  const rows = registrations.map((reg) => {
    const sessionId = crypto.randomUUID();
    sessionMap.set(reg.id, sessionId);
    return {
      id: sessionId,
      student_id: rollToId.get(reg.rollNumber),
      exam_id: reg.testId,
      session_token: reg.sessionToken ?? `session_${sessionId}`,
      status: reg.status === "completed" ? "completed" : "active",
      submission_type: reg.status === "completed" ? "manual" : null,
      violation_count: reg.violationCount ?? 0,
      max_violations: 1,
      started_at: reg.startedAt ?? reg.createdAt ?? new Date().toISOString(),
      submitted_at: reg.completedAt ?? null,
      last_activity: reg.completedAt ?? reg.startedAt ?? reg.createdAt ?? new Date().toISOString(),
      allocated_duration: testDuration.get(reg.testId) ?? 60
    };
  });

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("exam_sessions").insert(batch);
    if (error) throw error;
  }

  return sessionMap;
}

async function insertStudentQuestionMapping(sessionMap, registrationsById, tests, questionMap) {
  const rows = [];
  for (const [registrationId, sessionId] of sessionMap.entries()) {
    const registration = registrationsById.get(registrationId);
    const testId = registration?.testId ?? null;
    const test = tests.find((item) => item.id === testId);
    if (!test) continue;
    test.questions.forEach((question, index) => {
      const mappedId = questionMap.get(`${test.id}:${question.id}`);
      if (!mappedId) return;
      rows.push({
        session_id: sessionId,
        original_question_id: mappedId,
        shuffled_position: index + 1,
        created_at: new Date().toISOString()
      });
    });
  }
  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("student_question_mapping").insert(batch);
    if (error) throw error;
  }
}

async function insertResponses(examSessions, sessionMap, questionMap, tests) {
  const rows = [];
  for (const session of examSessions) {
    const sessionId = sessionMap.get(session.registrationId);
    if (!sessionId) continue;
    const test = tests.find((item) => item.id === session.testId);
    if (!test) continue;
    const answers = session.answers ?? {};
    for (const [oldQuestionId, response] of Object.entries(answers)) {
      const mappedId = questionMap.get(`${test.id}:${oldQuestionId}`);
      if (!mappedId) continue;
      rows.push({
        session_id: sessionId,
        question_id: mappedId,
        selected_option: Array.isArray(response) ? response.join(",") : String(response ?? ""),
        marked_for_review: false,
        time_spent: 0,
        last_modified_at: session.lastSavedAt ?? new Date().toISOString()
      });
    }
  }

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("student_responses").insert(batch);
    if (error) throw error;
  }
}

async function insertViolations(violations, sessionMap, tests) {
  const rows = violations.map((violation) => ({
    session_id: sessionMap.get(violation.registrationId),
    violation_type: mapViolationType(violation.type),
    violation_count: 1,
    action_taken: violation.type === "fullscreen" || violation.type === "visibility" ? "warning_5sec" : "exam_continued",
    violation_time: violation.createdAt ?? new Date().toISOString(),
    question_number: null,
    metadata: { testId: violation.testId, rollNumber: violation.rollNumber }
  })).filter((row) => row.session_id);

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("violation_logs").insert(batch);
    if (error) throw error;
  }
}

function mapViolationType(type) {
  switch (type) {
    case "visibility":
      return "tab_switch";
    case "blur":
      return "window_minimize";
    case "fullscreen":
      return "fullscreen_exit";
    case "copy":
      return "copy_attempt";
    case "paste":
      return "paste_attempt";
    case "contextmenu":
      return "screenshot_attempt";
    default:
      return "browser_blur";
  }
}

async function insertResults(attempts, sessionMap, rollToId) {
  const rows = attempts.map((attempt) => {
    const sessionId = attempt.registrationId ? sessionMap.get(attempt.registrationId) : null;
    if (!sessionId) return null;
    const totalQuestions = attempt.questionBreakdown?.length ?? attempt.correctCount + attempt.wrongCount + attempt.skippedCount;
    const attempted = attempt.correctCount + attempt.wrongCount;
    const percentage = attempt.totalMarks > 0 ? (attempt.score / attempt.totalMarks) * 100 : 0;
    return {
      session_id: sessionId,
      student_id: attempt.rollNumber ? rollToId.get(attempt.rollNumber) : null,
      exam_id: attempt.testId,
      total_questions: totalQuestions,
      attempted,
      unattempted: attempt.skippedCount,
      correct: attempt.correctCount,
      wrong: attempt.wrongCount,
      marked_for_review_count: 0,
      total_marks_possible: attempt.totalMarks,
      marks_obtained: attempt.score,
      percentage: Number(percentage.toFixed(2)),
      rank: null,
      percentile: null,
      total_time_taken: attempt.timeSpentSeconds ?? 0,
      average_time_per_question: totalQuestions > 0 ? (attempt.timeSpentSeconds ?? 0) / totalQuestions : 0,
      result_status: "calculated",
      calculated_at: attempt.completedAt ?? new Date().toISOString()
    };
  }).filter(Boolean);

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("exam_results").insert(batch);
    if (error) throw error;
  }
}

async function insertFeedback(feedbackEntries, sessionMap, rollToId) {
  const rows = feedbackEntries.map((entry) => ({
    session_id: sessionMap.get(entry.registrationId),
    student_id: rollToId.get(entry.rollNumber),
    difficulty_rating: entry.difficultyRating,
    ui_experience_rating: entry.uiRating,
    calculator_rating: entry.calculatorRating,
    overall_experience: Math.round((entry.difficultyRating + entry.uiRating + entry.calculatorRating) / 3),
    technical_issues: entry.issues ?? null,
    suggestions: entry.suggestions ?? null,
    positive_feedback: null,
    would_recommend: null,
    submitted_at: new Date().toISOString()
  })).filter((row) => row.session_id);

  for (const batch of chunk(rows, BATCH_SIZE)) {
    const { error } = await supabase.from("feedback").insert(batch);
    if (error) throw error;
  }
}

async function main() {
  console.log("Loading legacy data...");
  const legacy = await fetchLegacyState();
  const tests = legacy.tests ?? [];
  const registrations = legacy.examRegistrations ?? [];
  const registrationsById = new Map(registrations.map((reg) => [reg.id, reg]));
  const examSessions = legacy.examSessions ?? [];
  const examViolations = legacy.examViolations ?? [];
  const examFeedback = legacy.examFeedback ?? [];
  const attempts = legacy.attempts ?? [];

  console.log(`Found ${tests.length} tests, ${registrations.length} registrations.`);

  console.log("Upserting students...");
  const rollToId = await upsertStudents(registrations);

  console.log("Upserting exams...");
  await upsertExams(tests);

  console.log("Inserting questions...");
  const questionMap = await insertQuestions(tests);

  console.log("Inserting sessions...");
  const sessionMap = await insertExamSessions(registrations, rollToId, tests);

  console.log("Inserting question mappings...");
  await insertStudentQuestionMapping(sessionMap, registrationsById, tests, questionMap);

  console.log("Inserting responses...");
  await insertResponses(examSessions, sessionMap, questionMap, tests);

  console.log("Inserting violations...");
  await insertViolations(examViolations, sessionMap, tests);

  console.log("Inserting results...");
  await insertResults(attempts, sessionMap, rollToId);

  console.log("Inserting feedback...");
  await insertFeedback(examFeedback, sessionMap, rollToId);

  console.log("Migration complete.");
}

main().catch((error) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
