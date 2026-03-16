import crypto from "node:crypto";
import type { AttemptAnswer, Question, QuestionType } from "@/lib/types";
import { cloneTemplateQuestions } from "@/lib/seed";

export type AdaptiveConstraints = {
  total_time?: number; // seconds
  per_question_time?: number; // seconds
  number_of_questions?: number;
  subject_weights?: Record<string, number>;
  banned_topics?: string[];
  allowed_question_types?: QuestionType[];
};

export type AdaptiveQuestion = Question & {
  subject: string;
  difficulty: number; // 1..10
  time_seconds: number;
};

export type AdaptiveQuestionPublic = Omit<AdaptiveQuestion, "answer">;

type AdaptiveQuestionWithKey = AdaptiveQuestion & {
  answer: Question["answer"];
  signature: string;
};

export type AdaptiveSessionState = {
  id: string;
  userId: string;
  createdAt: string;
  updatedAt: string;
  phase: "iq_demo" | "main" | "finished";
  difficulty: number; // 1..10
  constraints: Required<Pick<AdaptiveConstraints, "total_time" | "per_question_time" | "number_of_questions" | "subject_weights" | "banned_topics" | "allowed_question_types">>;
  askedSignatures: string[];
  questions: AdaptiveQuestionWithKey[];
  answers: Array<{
    questionId: string;
    response?: AttemptAnswer;
    correct: boolean;
    timeSpentSeconds: number;
    at: string;
  }>;
};

const sessions =
  (globalThis as typeof globalThis & { __trinetraAdaptiveSessions?: Map<string, AdaptiveSessionState> })
    .__trinetraAdaptiveSessions ?? new Map<string, AdaptiveSessionState>();

(globalThis as typeof globalThis & { __trinetraAdaptiveSessions?: Map<string, AdaptiveSessionState> })
  .__trinetraAdaptiveSessions = sessions;

function nowIso() {
  return new Date().toISOString();
}

function clampDifficulty(value: number) {
  return Math.max(1, Math.min(10, Math.round(value)));
}

function normalizeTopic(value: string) {
  return value.trim().toLowerCase();
}

function signatureFromPrompt(prompt: string) {
  return crypto.createHash("sha256").update(prompt.trim().toLowerCase()).digest("hex");
}

function signatureFromParts(parts: Array<string | number | undefined | null>) {
  return crypto
    .createHash("sha256")
    .update(parts.filter((value) => value !== undefined && value !== null).join("|").trim().toLowerCase())
    .digest("hex");
}

function normalizeConstraints(input: AdaptiveConstraints | undefined) {
  const total_time = Number(input?.total_time ?? 30 * 60);
  const per_question_time = Number(input?.per_question_time ?? 90);
  const number_of_questions = Number(input?.number_of_questions ?? 10);
  const subject_weights = input?.subject_weights && Object.keys(input.subject_weights).length
    ? input.subject_weights
    : {
        "General Aptitude": 2,
        "Engineering Mathematics": 2,
        "Discrete Mathematics": 2,
        Algorithms: 1,
        "Data Structures": 1
      };
  const banned_topics = Array.isArray(input?.banned_topics) ? input!.banned_topics : [];
  const allowed_question_types: QuestionType[] =
    Array.isArray(input?.allowed_question_types) && input!.allowed_question_types.length
      ? (input!.allowed_question_types as QuestionType[])
      : (["MCQ", "MSQ", "NAT"] as QuestionType[]);

  return {
    total_time: Number.isFinite(total_time) && total_time > 60 ? Math.floor(total_time) : 30 * 60,
    per_question_time: Number.isFinite(per_question_time) && per_question_time >= 15 ? Math.floor(per_question_time) : 90,
    number_of_questions: Number.isFinite(number_of_questions) && number_of_questions >= 3 ? Math.floor(number_of_questions) : 10,
    subject_weights,
    banned_topics,
    allowed_question_types
  };
}

function weightedPick(weights: Record<string, number>) {
  const entries = Object.entries(weights).filter(([, w]) => Number.isFinite(w) && w > 0);
  if (!entries.length) return "General Aptitude";
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let roll = Math.random() * total;
  for (const [key, w] of entries) {
    roll -= w;
    if (roll <= 0) return key;
  }
  return entries[entries.length - 1]![0];
}

function isCorrect(question: Question, response: AttemptAnswer | undefined) {
  if (response === undefined || (Array.isArray(response) ? response.length === 0 : String(response).trim() === "")) {
    return false;
  }
  if (question.type === "MSQ") {
    const left = [...(question.answer as string[])].sort().join(",");
    const right = [...((response as string[]) ?? [])].sort().join(",");
    return left === right;
  }
  if (question.type === "NAT") {
    return String(question.answer).trim() === String(response).trim();
  }
  return String(question.answer).trim().toUpperCase() === String(response).trim().toUpperCase();
}

function updateDifficulty(current: number, correct: boolean, timeSpentSeconds: number, perQuestionTime: number) {
  const ratio = perQuestionTime > 0 ? timeSpentSeconds / perQuestionTime : 1;
  if (correct) {
    if (ratio <= 0.6) return clampDifficulty(current + 2);
    return clampDifficulty(current + 1);
  }
  if (ratio >= 1.2) return clampDifficulty(current - 2);
  return clampDifficulty(current - 1);
}

function coerceQuestionType(allowed: QuestionType[], suggested: QuestionType) {
  return allowed.includes(suggested) ? suggested : allowed[0] ?? "MCQ";
}

function filterBannedTopic(question: { topic: string }, banned: string[]) {
  if (!banned.length) return true;
  const topic = normalizeTopic(question.topic || "");
  return !banned.some((b) => topic.includes(normalizeTopic(b)));
}

function randInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickOne<T>(items: T[]) {
  return items[Math.floor(Math.random() * items.length)]!;
}

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function pickQuestionType(allowed: QuestionType[]) {
  const fallback: QuestionType[] = ["MCQ", "MSQ", "NAT"];
  return pickOne(allowed.length ? allowed : fallback);
}

function gateMarksFor(type: QuestionType, difficulty: number) {
  if (type === "MCQ") {
    const marks = difficulty >= 7 ? 2 : 1;
    return { marks, negativeMarks: marks === 2 ? 0.67 : 0.33 };
  }
  if (type === "MSQ") {
    return { marks: 2, negativeMarks: 0 };
  }
  return { marks: difficulty >= 6 ? 2 : 1, negativeMarks: 0 };
}

type GeneratedQuestion = Omit<Question, "id"> & { subject: string };

function asMcq(prompt: string, options: string[], correctIndex: number, topic: string, subject: string, difficulty: number): GeneratedQuestion {
  const { marks, negativeMarks } = gateMarksFor("MCQ", difficulty);
  return {
    subject,
    type: "MCQ",
    prompt,
    options,
    answer: String.fromCharCode(65 + correctIndex),
    marks,
    negativeMarks,
    topic
  };
}

function asMsq(prompt: string, options: string[], correctIndices: number[], topic: string, subject: string, difficulty: number): GeneratedQuestion {
  const { marks, negativeMarks } = gateMarksFor("MSQ", difficulty);
  return {
    subject,
    type: "MSQ",
    prompt,
    options,
    answer: correctIndices.map((idx) => String.fromCharCode(65 + idx)).sort(),
    marks,
    negativeMarks,
    topic
  };
}

function asNat(prompt: string, answer: string, topic: string, subject: string, difficulty: number): GeneratedQuestion {
  const { marks, negativeMarks } = gateMarksFor("NAT", difficulty);
  return {
    subject,
    type: "NAT",
    prompt,
    answer,
    marks,
    negativeMarks,
    topic
  };
}

function generateAptitude(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "General Aptitude";
  if (type === "NAT") {
    const a = randInt(12, difficulty >= 7 ? 45 : 30);
    const b = randInt(3, difficulty >= 7 ? 12 : 9);
    const p = randInt(20, 60);
    // A is p% more than B. If B=b, A = b*(100+p)/100.
    const prompt = `A is ${p}% more than B. If B = ${b}, what is the value of A? (Enter the numeric value.)`;
    const answer = ((b * (100 + p)) / 100).toFixed(2).replace(/\.00$/, "");
    return asNat(prompt, answer, "Percentages", subject, difficulty);
  }

  if (type === "MSQ") {
    const prompt = "Select all statements that are always true for real numbers a and b.";
    const options = [
      "a + b = b + a",
      "a * b = b * a",
      "(a + b)^2 = a^2 + b^2",
      "If a > b then a^2 > b^2"
    ];
    return asMsq(prompt, options, [0, 1], "Basic Algebra", subject, difficulty);
  }

  const x = randInt(2, difficulty >= 7 ? 9 : 6);
  const y = randInt(2, difficulty >= 7 ? 9 : 6);
  const correct = x * y + x + y;
  const prompt = `If x = ${x} and y = ${y}, what is the value of xy + x + y?`;
  const distractors = shuffle([correct - 1, correct + 1, correct + x, correct + y].map(String));
  const options = shuffle([String(correct), ...distractors.slice(0, 3)]);
  const correctIndex = options.indexOf(String(correct));
  return asMcq(prompt, options, correctIndex, "Arithmetic", subject, difficulty);
}

function generateEngineeringMath(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "Engineering Mathematics";
  const topic = pickOne(["Linear Algebra", "Calculus", "Probability"]);

  if (topic === "Linear Algebra") {
    if (type === "NAT") {
      const a = randInt(1, difficulty >= 7 ? 6 : 4);
      const b = randInt(1, difficulty >= 7 ? 6 : 4);
      const c = randInt(1, difficulty >= 7 ? 6 : 4);
      const d = randInt(1, difficulty >= 7 ? 6 : 4);
      const det = a * d - b * c;
      const prompt = `Let A = [[${a}, ${b}], [${c}, ${d}]]. What is det(A)? (Enter the numeric value.)`;
      return asNat(prompt, String(det), "Linear Algebra", subject, difficulty);
    }

    const a = randInt(1, 4);
    const b = randInt(1, 4);
    const prompt = `If A is a 2x2 matrix with eigenvalues ${a} and ${b}, what is trace(A)?`;
    const correct = a + b;
    const options = shuffle([String(correct), String(correct + 1), String(correct - 1), String(a * b)]);
    return asMcq(prompt, options, options.indexOf(String(correct)), "Linear Algebra", subject, difficulty);
  }

  if (topic === "Calculus") {
    if (type === "NAT") {
      const n = randInt(1, difficulty >= 7 ? 6 : 4);
      const prompt = `Compute the derivative: d/dx (x^${n}). (Enter the numeric coefficient of x^${Math.max(0, n - 1)}.)`;
      return asNat(prompt, String(n), "Calculus", subject, difficulty);
    }

    const k = randInt(1, difficulty >= 7 ? 6 : 4);
    const prompt = `What is the integral of ${k}x with respect to x? (Ignore the constant of integration.)`;
    const correct = `${k / 2}x^2`.replace(/\.5x\^2/, "x^2/2");
    const options = shuffle([`${k}x^2`, `${k}x`, correct, `${k / 2}x`].map(String));
    return asMcq(prompt, options, options.indexOf(correct), "Calculus", subject, difficulty);
  }

  // Probability
  if (type === "NAT") {
    const total = randInt(10, 20);
    const good = randInt(2, total - 2);
    const prompt = `A box has ${good} red balls and ${total - good} blue balls. One ball is drawn at random. What is the probability of drawing a red ball? (Enter as a decimal rounded to 2 places.)`;
    const answer = (good / total).toFixed(2);
    return asNat(prompt, answer, "Probability", subject, difficulty);
  }

  const total = randInt(10, 20);
  const good = randInt(2, total - 2);
  const correct = good / total;
  const options = shuffle([
    correct.toFixed(2),
    ((good + 1) / total).toFixed(2),
    (good / (total + 1)).toFixed(2),
    (1 - correct).toFixed(2)
  ]);
  const prompt = `A box has ${good} red balls and ${total - good} blue balls. One ball is drawn at random. What is P(red)?`;
  return asMcq(prompt, options, options.indexOf(correct.toFixed(2)), "Probability", subject, difficulty);
}

function generateDiscreteMath(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "Discrete Mathematics";
  const topic = pickOne(["Logic", "Combinatorics", "Graph Theory"]);

  if (topic === "Logic") {
    const prompt = "Which of the following is logically equivalent to (p -> q)?";
    const options = ["p AND q", "NOT p OR q", "p OR q", "NOT p AND q"];
    return asMcq(prompt, options, 1, "Logic", subject, difficulty);
  }

  if (topic === "Combinatorics") {
    if (type === "NAT") {
      const n = randInt(5, difficulty >= 7 ? 10 : 8);
      const r = randInt(2, Math.min(5, n - 1));
      let value = 1;
      for (let i = 0; i < r; i++) value *= (n - i);
      for (let i = 2; i <= r; i++) value /= i;
      const prompt = `Compute nCr for n = ${n} and r = ${r}. (Enter the numeric value.)`;
      return asNat(prompt, String(Math.round(value)), "Combinatorics", subject, difficulty);
    }

    const n = randInt(5, 9);
    const r = 2;
    const correct = (n * (n - 1)) / 2;
    const prompt = `How many ways to choose ${r} items from ${n} distinct items (order does not matter)?`;
    const options = shuffle([String(correct), String(n * (n - 1)), String(n), String(correct + 1)]);
    return asMcq(prompt, options, options.indexOf(String(correct)), "Combinatorics", subject, difficulty);
  }

  // Graph Theory
  if (type === "MSQ") {
    const prompt = "Select all statements that are true for any undirected graph.";
    const options = ["Sum of degrees is even", "Number of vertices is always even", "A tree with n vertices has n-1 edges", "A complete graph on n vertices has n(n-1)/2 edges"];
    return asMsq(prompt, options, [0, 2, 3], "Graph Theory", subject, difficulty);
  }
  const n = randInt(4, difficulty >= 7 ? 9 : 7);
  const correct = (n * (n - 1)) / 2;
  const prompt = `How many edges are there in a complete undirected graph with ${n} vertices?`;
  const options = shuffle([String(correct), String(n - 1), String(n * (n + 1) / 2), String(n * (n - 1))].map(String));
  return asMcq(prompt, options, options.indexOf(String(correct)), "Graph Theory", subject, difficulty);
}

function generateAlgorithms(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "Algorithms";
  if (type === "MSQ") {
    const prompt = "Select all algorithms that are comparison-based sorting algorithms.";
    const options = ["Merge sort", "Counting sort", "Quick sort", "Heap sort"];
    return asMsq(prompt, options, [0, 2, 3], "Sorting", subject, difficulty);
  }
  const prompt = "What is the worst-case time complexity of binary search on a sorted array of size n?";
  const options = ["O(1)", "O(log n)", "O(n)", "O(n log n)"];
  return asMcq(prompt, options, 1, "Complexity", subject, difficulty);
}

function generateDataStructures(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "Data Structures";
  if (type === "NAT") {
    const n = randInt(1, difficulty >= 7 ? 8 : 6);
    const prompt = `A stack starts empty. You push ${n} elements and then pop ${n} elements. How many elements remain in the stack? (Enter the numeric value.)`;
    return asNat(prompt, "0", "Stack", subject, difficulty);
  }

  const prompt = "Which data structure is most suitable for breadth-first traversal of a graph?";
  const options = ["Stack", "Queue", "Priority Queue", "Hash table"];
  return asMcq(prompt, options, 1, "Graph Traversal", subject, difficulty);
}

function generateFullSyllabus(type: QuestionType, difficulty: number): GeneratedQuestion | null {
  const subject = "Full Syllabus GATE Mock Test";
  const mapped = pickOne(["General Aptitude", "Engineering Mathematics", "Discrete Mathematics", "Algorithms", "Data Structures"]);
  const generators: Record<string, (t: QuestionType, d: number) => GeneratedQuestion | null> = {
    "General Aptitude": generateAptitude,
    "Engineering Mathematics": generateEngineeringMath,
    "Discrete Mathematics": generateDiscreteMath,
    Algorithms: generateAlgorithms,
    "Data Structures": generateDataStructures
  };
  const candidate = generators[mapped]?.(type, difficulty);
  if (!candidate) return null;
  return { ...candidate, subject };
}

function generatorForSubject(subject: string) {
  const normalized = subject.trim().toLowerCase();
  if (normalized.includes("aptitude")) return generateAptitude;
  if (normalized.includes("engineering mathematics") || normalized === "mathematics") return generateEngineeringMath;
  if (normalized.includes("discrete")) return generateDiscreteMath;
  if (normalized.includes("algorithm")) return generateAlgorithms;
  if (normalized.includes("data structure")) return generateDataStructures;
  if (normalized.includes("full syllabus")) return generateFullSyllabus;
  // Fallback to aptitude-like arithmetic for unknown subjects.
  return generateAptitude;
}

function generateOne(subject: string, difficulty: number, allowedTypes: QuestionType[], bannedTopics: string[], askedSignatures: string[], perQuestionTime: number): AdaptiveQuestionWithKey {
  const type = pickQuestionType(allowedTypes);
  const generator = generatorForSubject(subject);
  const attempts = 40;

  for (let i = 0; i < attempts; i++) {
    const effectiveType = i === 0 ? type : pickQuestionType(allowedTypes);
    const base = generator(effectiveType, difficulty);
    if (!base) continue;
    const coercedType = coerceQuestionType(allowedTypes, base.type);
    const withType = { ...base, type: coercedType };
    if (!filterBannedTopic(withType, bannedTopics)) continue;

    const signature = signatureFromParts([subject, withType.type, withType.topic, withType.prompt, ...(withType.options ?? [])]);
    if (askedSignatures.includes(signature)) continue;

    const question: AdaptiveQuestionWithKey = {
      ...withType,
      id: `ADP-${crypto.randomUUID().slice(0, 12)}`,
      subject,
      difficulty,
      time_seconds: perQuestionTime,
      signature
    };
    return question;
  }

  return fallbackGenerateOne(subject, difficulty, allowedTypes, bannedTopics, askedSignatures, perQuestionTime);
}

function fallbackGenerateOne(subject: string, difficulty: number, allowedTypes: QuestionType[], bannedTopics: string[], askedSignatures: string[], perQuestionTime: number): AdaptiveQuestionWithKey {
  const bank = cloneTemplateQuestions(subject);
  const candidates = bank
    .map((q) => ({ ...q, type: coerceQuestionType(allowedTypes, q.type) }))
    .filter((q) => filterBannedTopic(q, bannedTopics))
    .filter((q) => !askedSignatures.includes(signatureFromParts([subject, q.type, q.topic, q.prompt, ...(q.options ?? [])])));

  const picked = (candidates.length ? candidates : bank)[Math.floor(Math.random() * (candidates.length ? candidates.length : bank.length))]!;
  const signature = signatureFromParts([subject, picked.type, picked.topic, picked.prompt, ...(picked.options ?? [])]);
  const question: AdaptiveQuestionWithKey = {
    ...picked,
    id: `ADP-${crypto.randomUUID().slice(0, 12)}`,
    subject,
    difficulty,
    time_seconds: perQuestionTime,
    signature
  };
  return question;
}

export async function startAdaptiveSession(userId: string, constraints?: AdaptiveConstraints) {
  const normalized = normalizeConstraints(constraints);
  const sessionId = crypto.randomUUID();
  const createdAt = nowIso();

  const session: AdaptiveSessionState = {
    id: sessionId,
    userId,
    createdAt,
    updatedAt: createdAt,
    phase: "iq_demo",
    difficulty: 5,
    constraints: normalized,
    askedSignatures: [],
    questions: [],
    answers: []
  };

  // IQ demo: 2 questions, weighted subjects.
  const subjects = [weightedPick(normalized.subject_weights), weightedPick(normalized.subject_weights)];
  for (const subject of subjects) {
    const q = generateOne(subject, session.difficulty, normalized.allowed_question_types, normalized.banned_topics, session.askedSignatures, normalized.per_question_time);
    session.questions.push(q);
    session.askedSignatures.push(q.signature);
  }

  sessions.set(sessionId, session);
  return toPublicSession(session, { questions: session.questions.slice(0, 2) });
}

export function getAdaptiveSession(sessionId: string) {
  return sessions.get(sessionId) ?? null;
}

export async function answerAdaptiveQuestion(sessionId: string, questionId: string, response: AttemptAnswer | undefined, timeSpentSeconds: number) {
  const session = sessions.get(sessionId);
  if (!session) {
    throw new Error("Adaptive session not found. Please start again.");
  }

  const question = session.questions.find((q) => q.id === questionId);
  if (!question) {
    throw new Error("Question not found in this adaptive session.");
  }

  const correct = isCorrect(question, response);
  const nextDifficulty = updateDifficulty(session.difficulty, correct, Math.max(0, Number(timeSpentSeconds || 0)), session.constraints.per_question_time);
  session.difficulty = nextDifficulty;
  session.answers.push({
    questionId,
    response,
    correct,
    timeSpentSeconds: Math.max(0, Math.round(Number(timeSpentSeconds || 0))),
    at: nowIso()
  });

  // Transition to main after 2 IQ questions.
  const answeredCount = session.answers.length;
  if (session.phase === "iq_demo" && answeredCount >= 2) {
    session.phase = "main";
  }

  const totalTarget = session.constraints.number_of_questions;
  const totalQuestionsSoFar = session.questions.length;
  const finished = answeredCount >= totalTarget;

  const nextQuestions: AdaptiveQuestionWithKey[] = [];
  if (!finished) {
    const subject = weightedPick(session.constraints.subject_weights);
    const next = generateOne(subject, nextDifficulty, session.constraints.allowed_question_types, session.constraints.banned_topics, session.askedSignatures, session.constraints.per_question_time);
    session.questions.push(next);
    session.askedSignatures.push(next.signature);
    nextQuestions.push(next);
  } else {
    session.phase = "finished";
  }

  session.updatedAt = nowIso();
  sessions.set(sessionId, session);

  return toPublicSession(session, { questions: nextQuestions, finished, lastResult: { correct, difficulty: nextDifficulty } });
}

function toPublicQuestion(question: AdaptiveQuestionWithKey): AdaptiveQuestionPublic {
  const { answer: _answer, signature: _sig, ...rest } = question;
  return rest;
}

function toPublicSession(
  session: AdaptiveSessionState,
  extras: { questions: AdaptiveQuestionWithKey[]; finished?: boolean; lastResult?: { correct: boolean; difficulty: number } }
) {
  return {
    sessionId: session.id,
    phase: session.phase,
    difficulty: session.difficulty,
    constraints: session.constraints,
    questions: extras.questions.map(toPublicQuestion),
    progress: {
      answered: session.answers.length,
      total: session.constraints.number_of_questions
    },
    ...(extras.finished !== undefined ? { finished: extras.finished } : {}),
    ...(extras.lastResult ? { lastResult: extras.lastResult } : {})
  };
}
