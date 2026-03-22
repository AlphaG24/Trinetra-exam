import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { cloneTemplateQuestions, DEFAULT_VALIDITY_PLANS, seedDatabase, SUBJECT_LIBRARY, YEAR_OPTIONS } from "@/lib/seed";
import type {
  AcademicYear,
  AdminLoginPayload,
  AdminTestPayload,
  AdminTestUpdatePayload,
  AttemptAnswer,
  AttemptRecord,
  CatalogSeriesView,
  ContributorListing,
  Coupon,
  CreateContributorListingPayload,
  CreateCouponPayload,
  CreatePurchasePayload,
  CreateSeriesPayload,
  Database,
  Enrollment,
  ExamFeedback,
  ExamRegistration,
  ExamSession,
  ExamViolation,
  FeedbackEntry,
  LiveExamSession,
  Purchase,
  SessionRecord,
  StudentAuthPayload,
  StudentRegisterPayload,
  SubmitAttemptPayload,
  Test,
  TestFilters,
  TestSeries,
  TrackLiveExamSessionPayload,
  User,
  ValidityPlan
} from "@/lib/types";
import { evaluateAttempt } from "@/lib/exam";

const LEGACY_JSON_PATH = path.join(process.cwd(), "data", "trinetra-db.json");
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const REFERRAL_SIGNUP_BONUS = 10;
const DEFAULT_CONTRIBUTOR_SHARE = 60;
const HASH_PREFIX = "scrypt";
const DEMO_EMAILS = new Set(["student@trinetra.in", "contributor@trinetra.in"]);
const LIVE_EXAM_TTL_MS = 1000 * 90;

let pool: Pool | null = null;
let schemaReady = false;

function nowIso() {
  return new Date().toISOString();
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function normalizeString(value: string) {
  return value.trim().toLowerCase();
}

function dedupe(items: string[]) {
  return Array.from(new Set(items.filter(Boolean)));
}

function addMonths(baseDate: Date, months: number) {
  const next = new Date(baseDate);
  next.setMonth(next.getMonth() + months);
  return next;
}

function buildDefaultPlans(): ValidityPlan[] {
  return clone(DEFAULT_VALIDITY_PLANS).map((plan) => ({ ...plan }));
}

function createReferralCode(name: string, existingCodes: string[]) {
  const base = name.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5) || "TRI";
  let candidate = `${base}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  while (existingCodes.includes(candidate)) {
    candidate = `${base}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }
  return candidate;
}

function yearList(years?: AcademicYear[]) {
  return years?.length ? years : YEAR_OPTIONS;
}

function includesYear(test: Test, year?: AcademicYear) {
  if (!year) {
    return true;
  }
  return yearList(test.availabilityYears).includes(year);
}

function hashPassword(password: string) {
  if (password.startsWith(`${HASH_PREFIX}$`)) {
    return password;
  }
  const salt = randomUUID().replace(/-/g, "");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${HASH_PREFIX}$${salt}$${hash}`;
}

function verifyPassword(password: string, storedHash: string) {
  if (!storedHash.startsWith(`${HASH_PREFIX}$`)) {
    return storedHash === password;
  }
  const [, salt, hash] = storedHash.split("$");
  const candidate = scryptSync(password, salt, 64);
  const target = Buffer.from(hash, "hex");
  return candidate.length === target.length && timingSafeEqual(candidate, target);
}

function getPool() {
  if (pool) {
    return pool;
  }

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required for the PostgreSQL adapter.");
  }

  let resolvedConnectionString = connectionString;
  try {
    const url = new URL(connectionString);
    if (url.searchParams.has("sslmode") || url.searchParams.has("sslmode".toUpperCase())) {
      url.searchParams.delete("sslmode");
      url.searchParams.delete("SSLMode");
      resolvedConnectionString = url.toString();
    }
  } catch {
    resolvedConnectionString = connectionString;
  }

  const useSsl = !connectionString.includes("localhost") && !connectionString.includes("127.0.0.1");
  const sslOptions = useSsl ? { rejectUnauthorized: false } : undefined;

  pool = new Pool({
    connectionString: resolvedConnectionString,
    ssl: sslOptions,
    min: 20,
    max: 150
  });
  return pool;
}

function normalizeLoadedUser(user: User): User {
  return {
    id: user.id,
    email: user.email,
    password: user.password || hashPassword(randomUUID()),
    name: user.name,
    role: user.role,
    year: user.year,
    referralCode: user.referralCode || createReferralCode(user.name, []),
    referredByCode: user.referredByCode,
    walletBalance: Number(user.walletBalance || 0),
    createdAt: user.createdAt || nowIso()
  };
}

function normalizeLoadedTest(test: Test): Test {
  return {
    ...test,
    createdAt: test.createdAt || nowIso(),
    notes: test.notes || "",
    durationMinutes: Number(test.durationMinutes || 60),
    submissionPolicy: test.submissionPolicy || "both",
    availabilityYears: yearList(test.availabilityYears),
    gateSyllabusOnly: test.gateSyllabusOnly ?? true,
    assetSummary: {
      questionFiles: test.assetSummary?.questionFiles ?? [],
      answerFiles: test.assetSummary?.answerFiles ?? [],
      folderFiles: test.assetSummary?.folderFiles ?? []
    },
    questions: test.questions ?? []
  };
}

function normalizeLoadedAttempt(attempt: AttemptRecord): AttemptRecord {
  return {
    ...attempt,
    answeredCount: attempt.answeredCount ?? attempt.correctCount + attempt.wrongCount,
    timeSpentSeconds: attempt.timeSpentSeconds ?? 0
  };
}

function normalizeLoadedSeries(series: TestSeries): TestSeries {
  return {
    ...series,
    description: series.description || "",
    testIds: dedupe(series.testIds ?? []),
    couponRequired: series.couponRequired ?? series.allowCoupons ?? false,
    pricePlans: series.pricePlans?.length ? series.pricePlans : buildDefaultPlans(),
    tags: series.tags ?? [],
    createdAt: series.createdAt || nowIso()
  };
}

function normalizeLoadedCoupon(coupon: Coupon): Coupon {
  return {
    ...coupon,
    code: coupon.code.trim().toUpperCase(),
    applicableSeriesIds: dedupe(coupon.applicableSeriesIds ?? []),
    active: coupon.active ?? true,
    usedCount: Number(coupon.usedCount ?? 0),
    maxUses: Number(coupon.maxUses ?? 100),
    createdAt: coupon.createdAt || nowIso()
  };
}

function normalizeLoadedPurchase(purchase: Purchase): Purchase {
  return {
    ...purchase,
    basePrice: Number(purchase.basePrice || 0),
    discountAmount: Number(purchase.discountAmount || 0),
    walletAppliedAmount: Number(purchase.walletAppliedAmount || 0),
    finalPrice: Number(purchase.finalPrice || 0),
    referralBenefitAmount: Number(purchase.referralBenefitAmount || 0),
    contributorEarningAmount: Number(purchase.contributorEarningAmount || 0),
    paidAt: purchase.paidAt || nowIso()
  };
}

function normalizeLoadedEnrollment(enrollment: Enrollment): Enrollment {
  return {
    ...enrollment,
    purchasedAt: enrollment.purchasedAt || nowIso(),
    status: enrollment.status || "active"
  };
}

function normalizeLoadedLiveExamSession(session: LiveExamSession): LiveExamSession {
  return {
    ...session,
    lastSeenAt: session.lastSeenAt || nowIso()
  };
}

function normalizeLoadedFeedbackEntry(entry: FeedbackEntry): FeedbackEntry {
  return {
    id: entry.id,
    name: entry.name || "Anonymous",
    email: entry.email || "",
    role: entry.role || "other",
    rating: Math.max(1, Math.min(5, Number(entry.rating || 5))),
    message: entry.message || "",
    createdAt: entry.createdAt || nowIso()
  };
}

function pruneLiveExamSessions(state: Database) {
  const cutoff = Date.now() - LIVE_EXAM_TTL_MS;
  state.liveExamSessions = (state.liveExamSessions ?? []).filter((session) => new Date(session.lastSeenAt).getTime() >= cutoff);
}

function ensureAdminUser(state: Database) {
  const adminEmail = process.env.TRINETRA_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.TRINETRA_ADMIN_PASSWORD;
  const forceReset = isTruthyEnv(process.env.TRINETRA_ADMIN_FORCE_RESET);

  if (!adminEmail || !adminPassword) {
    return false;
  }

  const existing = state.users.find((user) => user.role === "admin" && normalizeString(user.email) === normalizeString(adminEmail));
  if (existing) {
    if (!forceReset) {
      return false;
    }
    existing.password = hashPassword(adminPassword);
    existing.name = process.env.TRINETRA_ADMIN_NAME || existing.name || "Trinetra Admin";
    return true;
  }

  state.users.push({
    id: `user-${randomUUID()}`,
    email: adminEmail,
    password: hashPassword(adminPassword),
    name: process.env.TRINETRA_ADMIN_NAME || "Trinetra Admin",
    role: "admin",
    referralCode: "TRIADMIN",
    walletBalance: 0,
    createdAt: nowIso()
  });

  return true;
}

function isTruthyEnv(value: string | undefined) {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function buildInitialDatabase(): Database {
  const state = clone(seedDatabase);

  if (existsSync(LEGACY_JSON_PATH)) {
    try {
      const raw = JSON.parse(readFileSync(LEGACY_JSON_PATH, "utf8")) as Partial<Database>;
      for (const legacyUser of raw.users ?? []) {
        if (!legacyUser.email || DEMO_EMAILS.has(normalizeString(legacyUser.email))) {
          continue;
        }
        state.users.push({
          id: legacyUser.id || `user-${randomUUID()}`,
          email: legacyUser.email.trim(),
          password: hashPassword(legacyUser.password || randomUUID()),
          name: legacyUser.name || "User",
          role: legacyUser.role || "student",
          year: legacyUser.year,
          referralCode: legacyUser.referralCode || createReferralCode(legacyUser.name || "User", state.users.map((item) => item.referralCode)),
          referredByCode: legacyUser.referredByCode,
          walletBalance: Number(legacyUser.walletBalance || 0),
          createdAt: legacyUser.createdAt || nowIso()
        });
      }
      state.tests = (raw.tests ?? []).map(normalizeLoadedTest);
      state.attempts = (raw.attempts ?? []).map(normalizeLoadedAttempt);
      state.sessions = raw.sessions ?? [];
      state.testSeries = (raw.testSeries ?? []).map(normalizeLoadedSeries);
      state.coupons = (raw.coupons ?? []).map(normalizeLoadedCoupon);
      state.purchases = (raw.purchases ?? []).map(normalizeLoadedPurchase);
      state.enrollments = (raw.enrollments ?? []).map(normalizeLoadedEnrollment);
      state.referralLedger = raw.referralLedger ?? [];
      state.contributorListings = raw.contributorListings ?? [];
      state.examRegistrations = raw.examRegistrations ?? [];
      state.examSessions = raw.examSessions ?? [];
      state.examViolations = raw.examViolations ?? [];
      state.examFeedback = raw.examFeedback ?? [];
      state.liveExamSessions = (raw.liveExamSessions ?? []).map(normalizeLoadedLiveExamSession);
      state.feedbackEntries = (raw.feedbackEntries ?? []).map(normalizeLoadedFeedbackEntry);
    } catch {
      // Ignore malformed legacy import and continue with clean seed state.
    }
  }

  if (!state.users.some((user) => user.role === "admin") && process.env.TRINETRA_ADMIN_EMAIL && process.env.TRINETRA_ADMIN_PASSWORD) {
    state.users.push({
      id: `user-${randomUUID()}`,
      email: process.env.TRINETRA_ADMIN_EMAIL,
      password: hashPassword(process.env.TRINETRA_ADMIN_PASSWORD),
      name: process.env.TRINETRA_ADMIN_NAME || "Trinetra Admin",
      role: "admin",
      referralCode: "TRIADMIN",
      walletBalance: 0,
      createdAt: nowIso()
    });
  }

  state.subjects = dedupe([...SUBJECT_LIBRARY, ...state.tests.map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
  state.examRegistrations = state.examRegistrations ?? [];
  state.examSessions = state.examSessions ?? [];
  state.examViolations = state.examViolations ?? [];
  state.examFeedback = state.examFeedback ?? [];
  state.liveExamSessions = state.liveExamSessions ?? [];
  state.feedbackEntries = state.feedbackEntries ?? [];
  return state;
}

async function ensureSchema(client: PoolClient) {
  if (schemaReady) {
    return;
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS trinetra_state (
      id INTEGER PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const existing = await client.query<{ data: Database }>("SELECT data FROM trinetra_state WHERE id = 1");
  if (existing.rowCount === 0) {
    const initial = buildInitialDatabase();
    await client.query("INSERT INTO trinetra_state (id, data) VALUES (1, $1::jsonb)", [JSON.stringify(initial)]);
  }

  schemaReady = true;
}

async function loadState(client: PoolClient, lock = false): Promise<Database> {
  await ensureSchema(client);
  const suffix = lock ? " FOR UPDATE" : "";
  const result = await client.query<{ data: Database }>(`SELECT data FROM trinetra_state WHERE id = 1${suffix}`);
  const state = result.rows[0]?.data ? clone(result.rows[0].data) : buildInitialDatabase();
  state.subjects = dedupe([...SUBJECT_LIBRARY, ...(state.tests ?? []).map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
  state.users = (state.users ?? []).map(normalizeLoadedUser);
  state.tests = (state.tests ?? []).map(normalizeLoadedTest);
  state.attempts = (state.attempts ?? []).map(normalizeLoadedAttempt);
  state.sessions = (state.sessions ?? []).filter(Boolean);
  state.testSeries = (state.testSeries ?? []).map(normalizeLoadedSeries);
  state.coupons = (state.coupons ?? []).map(normalizeLoadedCoupon);
  state.purchases = (state.purchases ?? []).map(normalizeLoadedPurchase);
  state.enrollments = (state.enrollments ?? []).map(normalizeLoadedEnrollment);
  state.referralLedger = state.referralLedger ?? [];
  state.contributorListings = state.contributorListings ?? [];
  state.examRegistrations = state.examRegistrations ?? [];
  state.examSessions = state.examSessions ?? [];
  state.examViolations = state.examViolations ?? [];
  state.examFeedback = state.examFeedback ?? [];
  state.liveExamSessions = (state.liveExamSessions ?? []).map(normalizeLoadedLiveExamSession);
  state.feedbackEntries = (state.feedbackEntries ?? []).map(normalizeLoadedFeedbackEntry);
  pruneLiveExamSessions(state);
  ensureAdminUser(state);
  return state;
}

async function saveState(client: PoolClient, state: Database) {
  state.subjects = dedupe([...SUBJECT_LIBRARY, ...state.tests.map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
  await client.query("UPDATE trinetra_state SET data = $1::jsonb, updated_at = NOW() WHERE id = 1", [JSON.stringify(state)]);
}

async function withState<T>(mutate: (state: Database) => Promise<T> | T): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const state = await loadState(client, true);
    const result = await mutate(state);
    await saveState(client, state);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function readState(): Promise<Database> {
  const client = await getPool().connect();
  try {
    return await loadState(client, false);
  } finally {
    client.release();
  }
}

function getActiveEnrollment(database: Database, userId: string, seriesId: string) {
  return database.enrollments.find((item) => item.userId === userId && item.seriesId === seriesId && item.status === "active" && new Date(item.validUntil).getTime() > Date.now());
}

function findUser(database: Database, userId: string) {
  return database.users.find((item) => item.id === userId);
}

export async function readDb(): Promise<Database> {
  return readState();
}

export async function writeDb(): Promise<void> {
  await withState((state) => state);
}

export async function getTests(filters: TestFilters = {}): Promise<Test[]> {
  const database = await readDb();
  const search = filters.search?.trim().toLowerCase();
  return database.tests.filter((test) => {
    if (filters.subject && test.subject !== filters.subject) {
      return false;
    }
    if (!search) {
      return true;
    }
    const haystack = [test.title, test.subject, test.notes, ...test.questions.map((question) => question.topic)].join(" ").toLowerCase();
    return haystack.includes(search);
  });
}

export async function getTestById(testId: string): Promise<Test | undefined> {
  const database = await readDb();
  return database.tests.find((test) => test.id === testId);
}

export async function getSubjects(): Promise<string[]> {
  const database = await readDb();
  return dedupe([...SUBJECT_LIBRARY, ...database.tests.map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
}

export async function authenticateAdmin(payload: AdminLoginPayload): Promise<User | null> {
  if (!payload.email || !payload.password) {
    return null;
  }
  const database = await readDb();
  return database.users.find((user) => user.role === "admin" && normalizeString(user.email) === normalizeString(payload.email || "") && verifyPassword(payload.password || "", user.password)) ?? null;
}

export async function registerUser(payload: StudentRegisterPayload): Promise<User> {
  return withState((state) => {
    if (state.users.some((user) => normalizeString(user.email) === normalizeString(payload.email))) {
      throw new Error("Email is already registered.");
    }

    const referralCandidate = payload.referredByCode?.trim().toUpperCase();
    if (referralCandidate && !state.users.some((user) => user.referralCode === referralCandidate)) {
      throw new Error("Referral code not found.");
    }

    const referrer = referralCandidate ? state.users.find((item) => item.referralCode === referralCandidate) : undefined;

    const user: User = {
      id: `user-${randomUUID()}`,
      email: payload.email.trim(),
      password: hashPassword(payload.password),
      name: payload.name.trim(),
      role: payload.role,
      year: payload.year,
      referralCode: createReferralCode(payload.name, state.users.map((item) => item.referralCode)),
      referredByCode: referralCandidate,
      walletBalance: referrer ? REFERRAL_SIGNUP_BONUS : 0,
      createdAt: nowIso()
    };

    state.users.push(user);
    if (referrer) {
      referrer.walletBalance = roundCurrency(referrer.walletBalance + REFERRAL_SIGNUP_BONUS);
      state.referralLedger.unshift({
        id: `ledger-${randomUUID()}`,
        referrerUserId: referrer.id,
        referredUserId: user.id,
        purchaseId: `signup-bonus-${user.id}`,
        amount: REFERRAL_SIGNUP_BONUS,
        createdAt: user.createdAt
      });
      state.referralLedger.unshift({
        id: `ledger-${randomUUID()}`,
        referrerUserId: user.id,
        referredUserId: referrer.id,
        purchaseId: `signup-bonus-${user.id}`,
        amount: REFERRAL_SIGNUP_BONUS,
        createdAt: user.createdAt
      });
    }
    return user;
  });
}

export async function authenticateUser(payload: StudentAuthPayload): Promise<User | null> {
  const database = await readDb();
  return database.users.find((user) => user.role !== "admin" && normalizeString(user.email) === normalizeString(payload.email) && verifyPassword(payload.password, user.password)) ?? null;
}

export async function authenticateOrCreateGoogleUser(payload: { email: string; name: string; year?: AcademicYear; role?: "student" | "contributor"; referredByCode?: string }): Promise<User> {
  return withState((state) => {
    const existing = state.users.find((user) => normalizeString(user.email) === normalizeString(payload.email));
    if (existing) {
      if (existing.role === "admin") {
        throw new Error("Admin accounts cannot use student Google sign-in.");
      }
      return existing;
    }

    if (!payload.year || !payload.role) {
      throw new Error("Select year and account type before first Google sign-in.");
    }

    const referralCandidate = payload.referredByCode?.trim().toUpperCase();
    if (referralCandidate && !state.users.some((user) => user.referralCode === referralCandidate)) {
      throw new Error("Referral code not found.");
    }

    const referrer = referralCandidate ? state.users.find((item) => item.referralCode === referralCandidate) : undefined;

    const user: User = {
      id: `user-${randomUUID()}`,
      email: payload.email.trim(),
      password: hashPassword(randomUUID()),
      name: payload.name.trim(),
      role: payload.role,
      year: payload.year,
      referralCode: createReferralCode(payload.name, state.users.map((item) => item.referralCode)),
      referredByCode: referralCandidate,
      walletBalance: referrer ? REFERRAL_SIGNUP_BONUS : 0,
      createdAt: nowIso()
    };

    state.users.push(user);
    if (referrer) {
      referrer.walletBalance = roundCurrency(referrer.walletBalance + REFERRAL_SIGNUP_BONUS);
      state.referralLedger.unshift({
        id: `ledger-${randomUUID()}`,
        referrerUserId: referrer.id,
        referredUserId: user.id,
        purchaseId: `signup-bonus-${user.id}`,
        amount: REFERRAL_SIGNUP_BONUS,
        createdAt: user.createdAt
      });
      state.referralLedger.unshift({
        id: `ledger-${randomUUID()}`,
        referrerUserId: user.id,
        referredUserId: referrer.id,
        purchaseId: `signup-bonus-${user.id}`,
        amount: REFERRAL_SIGNUP_BONUS,
        createdAt: user.createdAt
      });
    }
    return user;
  });
}

export async function createSession(user: User): Promise<SessionRecord> {
  return withState((state) => {
    state.sessions = state.sessions.filter((item) => !(item.userId === user.id && item.role === user.role));
    const session: SessionRecord = {
      token: randomUUID(),
      userId: user.id,
      role: user.role,
      createdAt: nowIso(),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
    };
    state.sessions.push(session);
    return session;
  });
}

export async function getSessionUser(token?: string | null, expectedRole?: User["role"] | User["role"][]): Promise<User | null> {
  if (!token) {
    return null;
  }

  return withState((state) => {
    const session = state.sessions.find((item) => item.token === token);
    if (!session) {
      return null;
    }
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      state.sessions = state.sessions.filter((item) => item.token !== token);
      return null;
    }
    if (expectedRole) {
      const roles = Array.isArray(expectedRole) ? expectedRole : [expectedRole];
      if (!roles.includes(session.role)) {
        return null;
      }
    }
    return state.users.find((item) => item.id === session.userId) ?? null;
  });
}

export async function destroySession(token?: string | null): Promise<void> {
  if (!token) {
    return;
  }
  await withState((state) => {
    state.sessions = state.sessions.filter((item) => item.token !== token);
  });
}

export async function createTest(payload: AdminTestPayload): Promise<Test> {
  return withState((state) => {
    const test: Test = {
      id: `test-${randomUUID()}`,
      title: payload.title.trim(),
      subject: payload.subject,
      durationMinutes: Number(payload.durationMinutes),
      submissionPolicy: payload.submissionPolicy,
      questionSourceType: payload.questionSourceType,
      answerSourceType: payload.answerSourceType,
      notes: payload.notes.trim(),
      createdAt: nowIso(),
      availabilityYears: yearList(payload.availabilityYears),
      gateSyllabusOnly: payload.gateSyllabusOnly,
      assetSummary: payload.assetSummary,
      questions: payload.questions,
      parseSummary: payload.parseSummary
    };
    state.tests.unshift(test);
    return test;
  });
}

export async function createManyTests(payloads: AdminTestPayload[]): Promise<Test[]> {
  return withState((state) => {
    const created = payloads.map((payload) => ({
      id: `test-${randomUUID()}`,
      title: payload.title.trim(),
      subject: payload.subject,
      durationMinutes: Number(payload.durationMinutes),
      submissionPolicy: payload.submissionPolicy,
      questionSourceType: payload.questionSourceType,
      answerSourceType: payload.answerSourceType,
      notes: payload.notes.trim(),
      createdAt: nowIso(),
      availabilityYears: yearList(payload.availabilityYears),
      gateSyllabusOnly: payload.gateSyllabusOnly,
      assetSummary: payload.assetSummary,
      questions: payload.questions,
      parseSummary: payload.parseSummary
    }));
    state.tests = [...created, ...state.tests];
    return created;
  });
}

export async function updateTest(payload: AdminTestUpdatePayload): Promise<Test> {
  return withState((state) => {
    const index = state.tests.findIndex((item) => item.id === payload.testId);
    if (index === -1) {
      throw new Error("Test not found.");
    }
    const current = state.tests[index];
    const updated: Test = {
      ...current,
      notes: payload.notes.trim(),
      questions: payload.questions,
      parseSummary: {
        source: "manual",
        parsedQuestionCount: payload.questions.length,
        answerCoverage: payload.questions.length ? 1 : 0,
        warnings: []
      }
    };
    state.tests[index] = updated;
    return updated;
  });
}

export async function deleteTest(testId: string): Promise<void> {
  await withState((state) => {
    state.tests = state.tests.filter((item) => item.id !== testId);
    state.attempts = state.attempts.filter((item) => item.testId !== testId);
    const emptySeriesIds: string[] = [];
    state.testSeries = state.testSeries
      .map((series) => {
        const nextIds = series.testIds.filter((item) => item !== testId);
        if (nextIds.length === 0) {
          emptySeriesIds.push(series.id);
        }
        return { ...series, testIds: nextIds };
      })
      .filter((series) => !emptySeriesIds.includes(series.id));
    if (emptySeriesIds.length) {
      state.purchases = state.purchases.filter((item) => !emptySeriesIds.includes(item.seriesId));
      state.enrollments = state.enrollments.filter((item) => !emptySeriesIds.includes(item.seriesId));
      state.contributorListings = state.contributorListings.filter((item) => !emptySeriesIds.includes(item.seriesId));
      state.coupons = state.coupons.map((coupon) => ({ ...coupon, applicableSeriesIds: coupon.applicableSeriesIds.filter((item) => !emptySeriesIds.includes(item)) }));
    }
  });
}

export async function deleteSeries(seriesId: string): Promise<void> {
  await withState((state) => {
    state.testSeries = state.testSeries.filter((item) => item.id !== seriesId);
    state.purchases = state.purchases.filter((item) => item.seriesId !== seriesId);
    state.enrollments = state.enrollments.filter((item) => item.seriesId !== seriesId);
    state.contributorListings = state.contributorListings.filter((item) => item.seriesId !== seriesId);
      state.coupons = state.coupons.map((coupon) => ({ ...coupon, applicableSeriesIds: coupon.applicableSeriesIds.filter((item) => item !== seriesId) }));
  });
}

export async function getCatalogSeriesViews(userId?: string, filters: TestFilters = {}): Promise<CatalogSeriesView[]> {
  const database = await readDb();
  const search = filters.search?.trim().toLowerCase();
  const user = userId ? database.users.find((item) => item.id === userId) : undefined;

  return database.testSeries
    .filter((series) => series.isPublished)
    .filter((series) => !filters.subject || series.subject === filters.subject)
    .filter((series) => {
      if (!search) {
        return true;
      }
      const contributor = series.contributorUserId ? database.users.find((item) => item.id === series.contributorUserId) : null;
      const haystack = [series.title, series.subject, series.description, ...series.tags, contributor?.name ?? ""].join(" ").toLowerCase();
      return haystack.includes(search);
    })
    .map((series) => {
      const tests = series.testIds
        .map((id) => database.tests.find((test) => test.id === id))
        .filter((test): test is Test => Boolean(test))
        .filter((test) => test.questions.length > 0 && includesYear(test, user?.year));
      const listing = database.contributorListings.find((item) => item.seriesId === series.id && item.status === "approved");
      const contributor = series.contributorUserId ? database.users.find((item) => item.id === series.contributorUserId) : null;
      const activeEnrollment = userId ? getActiveEnrollment(database, userId, series.id) : undefined;
      return {
        ...series,
        tests,
        hasAccess: Boolean(activeEnrollment),
        activeEnrollment,
        listing,
        contributor: contributor ? { id: contributor.id, name: contributor.name, email: contributor.email } : undefined
      };
    });
}

export async function createSeries(payload: CreateSeriesPayload, createdByUserId: string): Promise<TestSeries> {
  return withState((state) => {
    const series: TestSeries = {
      id: `series-${randomUUID()}`,
      title: payload.title.trim(),
      subject: payload.subject,
      description: payload.description.trim(),
      testIds: dedupe(payload.testIds),
      createdByUserId,
      isPublished: true,
      allowCoupons: payload.allowCoupons,
      couponRequired: payload.couponRequired,
      marketplace: payload.marketplace,
      pricePlans: payload.pricePlans.length ? payload.pricePlans : buildDefaultPlans(),
      tags: payload.tags,
      createdAt: nowIso()
    };
    state.testSeries.unshift(series);
    return series;
  });
}

export async function createCoupon(payload: CreateCouponPayload, createdByUserId: string): Promise<Coupon> {
  return withState((state) => {
    const code = payload.code.trim().toUpperCase();
    if (state.coupons.some((item) => item.code === code)) {
      throw new Error("Coupon code already exists.");
    }
    const coupon: Coupon = {
      id: `coupon-${randomUUID()}`,
      code,
      type: payload.type,
      value: Number(payload.value),
      applicableSeriesIds: dedupe(payload.applicableSeriesIds),
      active: payload.active,
      maxUses: Number(payload.maxUses),
      usedCount: 0,
      expiresAt: payload.expiresAt,
      createdByUserId,
      createdAt: nowIso()
    };
    state.coupons.unshift(coupon);
    return coupon;
  });
}

function resolveCoupon(database: Database, series: TestSeries, couponCode?: string) {
  if (series.couponRequired && !couponCode?.trim()) {
    throw new Error("A valid coupon code is required to unlock this series.");
  }
  if (!couponCode?.trim()) {
    return { coupon: null as Coupon | null };
  }
  const coupon = database.coupons.find((item) => item.code === couponCode.trim().toUpperCase());
  if (!coupon || !coupon.active) {
    throw new Error("Coupon is invalid or inactive.");
  }
  if (coupon.usedCount >= coupon.maxUses) {
    throw new Error("Coupon usage limit reached.");
  }
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() <= Date.now()) {
    throw new Error("Coupon has expired.");
  }
  if (!series.allowCoupons || !coupon.applicableSeriesIds.includes(series.id)) {
    throw new Error("Coupon is not valid for this series.");
  }
  return { coupon };
}

export type PurchaseCalculation = {
  user: User;
  series: TestSeries;
  plan: ValidityPlan;
  coupon: Coupon | null;
  basePrice: number;
  discountAmount: number;
  walletAppliedAmount: number;
  finalPrice: number;
  contributorEarningAmount: number;
  referralBenefitAmount: number;
};

export async function calculatePurchase(userId: string, payload: CreatePurchasePayload): Promise<PurchaseCalculation> {
  const database = await readDb();
  const user = database.users.find((item) => item.id === userId && item.role !== "admin");
  if (!user) {
    throw new Error("User not found.");
  }
  const series = database.testSeries.find((item) => item.id === payload.seriesId && item.isPublished);
  if (!series) {
    throw new Error("Series not found.");
  }
  const plan = series.pricePlans.find((item) => item.id === payload.planId);
  if (!plan) {
    throw new Error("Selected validity plan was not found.");
  }
  const { coupon } = resolveCoupon(database, series, payload.couponCode);
  const basePrice = roundCurrency(plan.price);
  let discountAmount = 0;
  if (coupon) {
    discountAmount = coupon.type === "waive" ? basePrice : coupon.type === "fixed" ? Math.min(basePrice, roundCurrency(coupon.value)) : roundCurrency((basePrice * coupon.value) / 100);
  }
  const discountedPrice = Math.max(0, roundCurrency(basePrice - discountAmount));
  const walletAppliedAmount = Math.min(roundCurrency(user.walletBalance), discountedPrice);
  const finalPrice = Math.max(0, roundCurrency(discountedPrice - walletAppliedAmount));
  const listing = database.contributorListings.find((item) => item.seriesId === series.id && item.status === "approved");
  const contributorSharePercent = listing?.revenueSharePercent ?? (series.marketplace ? DEFAULT_CONTRIBUTOR_SHARE : 0);
  const contributorEarningAmount = series.contributorUserId ? roundCurrency((finalPrice * contributorSharePercent) / 100) : 0;
  const referralBenefitAmount = 0;
  return { user, series, plan, coupon, basePrice, discountAmount, walletAppliedAmount, finalPrice, contributorEarningAmount, referralBenefitAmount };
}

export async function createPurchase(userId: string, payload: CreatePurchasePayload) {
  return withState(async (state) => {
    const { user, series, plan, coupon, basePrice, discountAmount, walletAppliedAmount, finalPrice, contributorEarningAmount, referralBenefitAmount } = await calculatePurchase(userId, payload);

    const purchase: Purchase = {
      id: `purchase-${randomUUID()}`,
      userId: user.id,
      seriesId: series.id,
      planId: plan.id,
      accessEmail: user.email,
      basePrice,
      discountAmount,
      walletAppliedAmount,
      finalPrice,
      couponCode: coupon?.code,
      referralBenefitAmount,
      contributorEarningAmount,
      contributorUserId: series.contributorUserId,
      paidAt: nowIso(),
      status: finalPrice === 0 ? "waived" : "paid"
    };

    const existingEnrollment = state.enrollments.find((item) => item.userId === user.id && item.seriesId === series.id);
    const startingPoint = existingEnrollment && new Date(existingEnrollment.validUntil).getTime() > Date.now() ? new Date(existingEnrollment.validUntil) : new Date();
    const enrollment: Enrollment = existingEnrollment
      ? {
          ...existingEnrollment,
          planId: plan.id,
          purchaseId: purchase.id,
          accessEmail: user.email,
          purchasedAt: purchase.paidAt,
          validUntil: addMonths(startingPoint, plan.durationMonths).toISOString(),
          status: "active"
        }
      : {
          id: `enrollment-${randomUUID()}`,
          userId: user.id,
          seriesId: series.id,
          planId: plan.id,
          purchaseId: purchase.id,
          accessEmail: user.email,
          purchasedAt: purchase.paidAt,
          validUntil: addMonths(startingPoint, plan.durationMonths).toISOString(),
          status: "active"
        };

    state.purchases.unshift(purchase);
    state.enrollments = [...state.enrollments.filter((item) => item.id !== enrollment.id), enrollment];
    if (walletAppliedAmount > 0) {
      const purchasingUser = state.users.find((item) => item.id === user.id);
      if (purchasingUser) {
        purchasingUser.walletBalance = roundCurrency(Math.max(0, purchasingUser.walletBalance - walletAppliedAmount));
      }
    }

    if (coupon) {
      state.coupons = state.coupons.map((item) => (item.id === coupon.id ? { ...item, usedCount: item.usedCount + 1 } : item));
    }
    if (series.contributorUserId && contributorEarningAmount > 0) {
      const contributor = state.users.find((item) => item.id === series.contributorUserId);
      if (contributor) {
        contributor.walletBalance = roundCurrency(contributor.walletBalance + contributorEarningAmount);
      }
    }

    return { purchase, enrollment };
  });
}

export async function getStudentAttempts(userId: string, subject?: string) {
  const database = await readDb();
  return database.attempts.filter((attempt) => attempt.userId === userId && (!subject || attempt.subject === subject));
}

export async function submitAttempt(payload: SubmitAttemptPayload) {
  return withState((state) => {
    const test = state.tests.find((item) => item.id === payload.testId);
    if (!test) {
      throw new Error("Test not found");
    }
    if (test.submissionPolicy === "manual" && payload.submissionMode === "auto") {
      throw new Error("This test requires manual final submission.");
    }
    if (test.submissionPolicy === "automatic" && payload.submissionMode === "manual") {
      throw new Error("This test is configured for automatic submission only.");
    }
    if (payload.userId) {
      const series = state.testSeries.find((item) => item.testIds.includes(test.id));
      if (series && !getActiveEnrollment(state, payload.userId, series.id)) {
        throw new Error("This test is locked. Purchase or renew the test series first.");
      }
    }
    const attempt = evaluateAttempt(test, payload);
    state.attempts.unshift(attempt);
    if (payload.userId) {
      state.liveExamSessions = state.liveExamSessions.filter((session) => !(session.userId === payload.userId && session.testId === payload.testId));
    }
    return attempt;
  });
}

export async function registerExamCandidate(payload: {
  testId: string;
  fullName: string;
  rollNumber: string;
  email: string;
  branch: string;
  section: string;
}) {
  return withState((state) => {
    const existing = state.examRegistrations.find((item) => item.testId === payload.testId && item.rollNumber === payload.rollNumber);
    if (existing?.status === "completed") {
      throw new Error("You have already completed this exam.");
    }

    const token = existing?.sessionToken ?? `exam-${randomUUID()}`;
    const now = nowIso();
    let registration: ExamRegistration;
    if (existing) {
      registration = {
        ...existing,
        fullName: payload.fullName,
        email: payload.email,
        branch: payload.branch,
        section: payload.section,
        sessionToken: token
      };
      state.examRegistrations = state.examRegistrations.map((item) => item.id === existing.id ? registration : item);
    } else {
      registration = {
        id: `examreg-${randomUUID()}`,
        testId: payload.testId,
        fullName: payload.fullName,
        rollNumber: payload.rollNumber,
        email: payload.email,
        branch: payload.branch,
        section: payload.section,
        status: "active",
        sessionToken: token,
        createdAt: now,
        violationCount: 0
      };
      state.examRegistrations.unshift(registration);
    }

    if (!state.examSessions.find((item) => item.token === token)) {
      state.examSessions.unshift({
        token,
        registrationId: registration.id,
        testId: registration.testId,
        rollNumber: registration.rollNumber,
        answers: {},
        createdAt: now,
        lastSavedAt: now
      });
    }

    return { registration, sessionToken: token };
  });
}

export async function getExamSessionByToken(token?: string | null) {
  if (!token) {
    return null;
  }
  const database = await readDb();
  const registration = database.examRegistrations.find((item) => item.sessionToken === token);
  if (!registration) {
    return null;
  }
  if (registration.status === "completed") {
    return { status: "completed" as const, registration };
  }
  const session = database.examSessions.find((item) => item.token === token);
  const test = database.tests.find((item) => item.id === registration.testId);
  if (!test) {
    throw new Error("Test not found.");
  }
  return {
    status: "active" as const,
    registration,
    session: session ?? {
      token,
      registrationId: registration.id,
      testId: registration.testId,
      rollNumber: registration.rollNumber,
      answers: {},
      createdAt: registration.createdAt,
      lastSavedAt: registration.createdAt
    },
    test
  };
}

export async function autosaveExamSession(token: string, answers: Record<string, AttemptAnswer>) {
  return withState((state) => {
    const registration = state.examRegistrations.find((item) => item.sessionToken === token);
    if (!registration) {
      throw new Error("Session not found.");
    }
    const now = nowIso();
    if (!registration.startedAt) {
      registration.startedAt = now;
    }
    const sessionIndex = state.examSessions.findIndex((item) => item.token === token);
    if (sessionIndex >= 0) {
      state.examSessions[sessionIndex] = { ...state.examSessions[sessionIndex]!, answers, lastSavedAt: now };
      return state.examSessions[sessionIndex]!;
    }
    const session: ExamSession = {
      token,
      registrationId: registration.id,
      testId: registration.testId,
      rollNumber: registration.rollNumber,
      answers,
      createdAt: now,
      lastSavedAt: now
    };
    state.examSessions.unshift(session);
    return session;
  });
}

export async function recordExamViolation(token: string, type: ExamViolation["type"]) {
  return withState((state) => {
    const registration = state.examRegistrations.find((item) => item.sessionToken === token);
    if (!registration) {
      throw new Error("Session not found.");
    }
    const now = nowIso();
    registration.violationCount = (registration.violationCount ?? 0) + 1;
    state.examViolations.unshift({
      id: `violation-${randomUUID()}`,
      registrationId: registration.id,
      testId: registration.testId,
      rollNumber: registration.rollNumber,
      type,
      createdAt: now
    });
    return { violationCount: registration.violationCount };
  });
}

export async function submitExamAttempt(token: string, submissionMode: "manual" | "auto", answers: Record<string, AttemptAnswer>) {
  return withState((state) => {
    const registration = state.examRegistrations.find((item) => item.sessionToken === token);
    if (!registration) {
      throw new Error("Session not found.");
    }
    if (registration.status === "completed") {
      throw new Error("Exam already completed.");
    }
    const test = state.tests.find((item) => item.id === registration.testId);
    if (!test) {
      throw new Error("Test not found.");
    }
    const startedAt = registration.startedAt ?? nowIso();
    const payload: SubmitAttemptPayload = {
      testId: test.id,
      studentName: registration.fullName,
      rollNumber: registration.rollNumber,
      studentEmail: registration.email,
      branch: registration.branch,
      section: registration.section,
      registrationId: registration.id,
      year: "Passout",
      startedAt,
      submissionMode,
      answers
    };
    const attempt = evaluateAttempt(test, payload);
    attempt.rollNumber = registration.rollNumber;
    attempt.studentEmail = registration.email;
    attempt.branch = registration.branch;
    attempt.section = registration.section;
    attempt.registrationId = registration.id;
    state.attempts.unshift(attempt);

    registration.status = "completed";
    registration.completedAt = nowIso();
    state.examSessions = state.examSessions.filter((item) => item.token !== token);
    return { attempt, registration };
  });
}

export async function submitExamFeedback(token: string, payload: { difficultyRating: number; uiRating: number; calculatorRating: number; issues?: string; suggestions?: string }) {
  return withState((state) => {
    const registration = state.examRegistrations.find((item) => item.sessionToken === token);
    if (!registration) {
      throw new Error("Session not found.");
    }
    const now = nowIso();
    state.examFeedback.unshift({
      id: `feedback-${randomUUID()}`,
      registrationId: registration.id,
      testId: registration.testId,
      rollNumber: registration.rollNumber,
      difficultyRating: payload.difficultyRating,
      uiRating: payload.uiRating,
      calculatorRating: payload.calculatorRating,
      issues: payload.issues,
      suggestions: payload.suggestions,
      submittedAt: now
    });
    registration.sessionToken = undefined;
    return { submittedAt: now };
  });
}

export async function trackLiveExamSession(userId: string, payload: TrackLiveExamSessionPayload) {
  return withState((state) => {
    const user = state.users.find((item) => item.id === userId);
    const test = state.tests.find((item) => item.id === payload.testId);
    if (!user || !test) {
      throw new Error("Unable to start live exam tracking.");
    }

    pruneLiveExamSessions(state);
    const sessionId = `${userId}:${test.id}`;
    const nextSession: LiveExamSession = {
      id: sessionId,
      userId: user.id,
      studentName: user.name,
      email: user.email,
      year: user.year ?? "Passout",
      testId: test.id,
      testTitle: test.title,
      subject: test.subject,
      startedAt: payload.startedAt,
      lastSeenAt: nowIso()
    };

    state.liveExamSessions = [
      nextSession,
      ...state.liveExamSessions.filter((session) => session.id !== sessionId)
    ];
  });
}

export async function clearLiveExamSession(userId: string, testId: string) {
  return withState((state) => {
    state.liveExamSessions = state.liveExamSessions.filter((session) => !(session.userId === userId && session.testId === testId));
  });
}

export async function createFeedback(payload: Omit<FeedbackEntry, "id" | "createdAt">) {
  return withState((state) => {
    const feedback: FeedbackEntry = {
      id: `feedback-${randomUUID()}`,
      name: payload.name.trim(),
      email: payload.email.trim().toLowerCase(),
      role: payload.role,
      rating: Math.max(1, Math.min(5, Number(payload.rating || 5))),
      message: payload.message.trim(),
      createdAt: nowIso()
    };
    state.feedbackEntries = [feedback, ...(state.feedbackEntries ?? [])];
    return feedback;
  });
}

export async function deleteFeedbackEntries(ids: string[]) {
  return withState((state) => {
    if (!ids.length) {
      return;
    }
    state.feedbackEntries = (state.feedbackEntries ?? []).filter((entry) => !ids.includes(entry.id));
  });
}

export async function getAccessibleTestsForUser(userId: string, filters: TestFilters = {}) {
  const database = await readDb();
  const user = database.users.find((item) => item.id === userId);
  const accessibleSeriesIds = new Set(
    database.enrollments
      .filter((item) => item.userId === userId && new Date(item.validUntil).getTime() > Date.now())
      .map((item) => item.seriesId)
  );
  const accessibleTestIds = new Set(database.testSeries.filter((item) => accessibleSeriesIds.has(item.id)).flatMap((item) => item.testIds));
  const search = filters.search?.trim().toLowerCase();
  return database.tests.filter((test) => {
    if (!accessibleTestIds.has(test.id) || test.questions.length === 0 || !includesYear(test, user?.year)) {
      return false;
    }
    if (filters.subject && test.subject !== filters.subject) {
      return false;
    }
    if (!search) {
      return true;
    }
    const haystack = [test.title, test.subject, test.notes, ...test.questions.map((question) => question.topic)].join(" ").toLowerCase();
    return haystack.includes(search);
  });
}

export async function getReferralSummary(userId: string) {
  const database = await readDb();
  const user = findUser(database, userId);
  if (!user) {
    throw new Error("User not found.");
  }
  const ledger = database.referralLedger
    .filter((item) => item.referrerUserId === userId)
    .map((item) => ({
      ...item,
      referredUser: database.users.find((userItem) => userItem.id === item.referredUserId)?.name ?? "Student"
    }));
  return { referralCode: user.referralCode, walletBalance: user.walletBalance, ledger };
}

export async function createContributorListing(payload: CreateContributorListingPayload, contributorUserId: string) {
  return withState((state) => {
    const contributor = state.users.find((user) => user.id === contributorUserId && user.role === "contributor");
    if (!contributor) {
      throw new Error("Contributor account not found.");
    }
    const series: TestSeries = {
      id: `series-${randomUUID()}`,
      title: payload.title.trim(),
      subject: payload.subject,
      description: payload.description.trim(),
      testIds: dedupe(payload.testIds),
      createdByUserId: contributor.id,
      contributorUserId: contributor.id,
      isPublished: false,
      allowCoupons: true,
      couponRequired: true,
      marketplace: true,
      pricePlans: payload.pricePlans.length ? payload.pricePlans : buildDefaultPlans(),
      tags: payload.tags,
      createdAt: nowIso()
    };
    const listing: ContributorListing = {
      id: `listing-${randomUUID()}`,
      contributorUserId: contributor.id,
      seriesId: series.id,
      headline: payload.headline.trim(),
      description: payload.description.trim(),
      revenueSharePercent: Number(payload.revenueSharePercent),
      status: "pending",
      createdAt: nowIso()
    };
    state.testSeries.unshift({ ...series, listingId: listing.id });
    state.contributorListings.unshift(listing);
    return { listing, series };
  });
}

export async function reviewContributorListing(listingId: string, status: ContributorListing["status"], adminNote?: string) {
  return withState((state) => {
    const listing = state.contributorListings.find((item) => item.id === listingId);
    if (!listing) {
      throw new Error("Contributor listing not found.");
    }
    listing.status = status;
    listing.adminNote = adminNote;
    const series = state.testSeries.find((item) => item.id === listing.seriesId);
    if (series) {
      series.isPublished = status === "approved";
      series.marketplace = true;
      series.contributorUserId = listing.contributorUserId;
      series.listingId = listing.id;
    }
    return { listing, series };
  });
}

export async function getAdminCommerceOverview() {
  const database = await readDb();
  const listings = database.contributorListings.map((listing) => ({
    ...listing,
    contributorName: database.users.find((user) => user.id === listing.contributorUserId)?.name ?? "Contributor",
    seriesTitle: database.testSeries.find((series) => series.id === listing.seriesId)?.title ?? "Series"
  }));
  return {
    users: database.users,
    tests: database.tests,
    series: database.testSeries,
    coupons: database.coupons,
    listings,
    purchases: database.purchases,
    enrollments: database.enrollments,
    liveExamSessions: database.liveExamSessions,
    feedbackEntries: database.feedbackEntries
  };
}

export async function exportAttemptsCsv() {
  const database = await readDb();
  const rows = database.attempts.map((attempt) => {
    const user = attempt.userId ? database.users.find((item) => item.id === attempt.userId) : undefined;
    const series = database.testSeries.find((item) => item.testIds.includes(attempt.testId));
    return {
      attemptId: attempt.attemptId,
      studentName: attempt.studentName,
      rollNumber: attempt.rollNumber ?? "",
      email: attempt.studentEmail ?? user?.email ?? "",
      branch: attempt.branch ?? "",
      section: attempt.section ?? "",
      year: attempt.year,
      subject: attempt.subject,
      seriesTitle: series?.title ?? "",
      testTitle: attempt.testTitle,
      score: attempt.score,
      totalMarks: attempt.totalMarks,
      correctCount: attempt.correctCount,
      wrongCount: attempt.wrongCount,
      skippedCount: attempt.skippedCount,
      answeredCount: attempt.answeredCount,
      timeSpentSeconds: attempt.timeSpentSeconds,
      startedAt: attempt.startedAt,
      completedAt: attempt.completedAt,
      submissionMode: attempt.submissionMode
    };
  });
  const headers = Object.keys(
    rows[0] ?? {
      attemptId: "",
      studentName: "",
      rollNumber: "",
      email: "",
      branch: "",
      section: "",
      year: "",
      subject: "",
      seriesTitle: "",
      testTitle: "",
      score: "",
      totalMarks: "",
      correctCount: "",
      wrongCount: "",
      skippedCount: "",
      answeredCount: "",
      timeSpentSeconds: "",
      startedAt: "",
      completedAt: "",
      submissionMode: ""
    }
  );
  return [headers.join(","), ...rows.map((row) => headers.map((header) => `"${String((row as Record<string, unknown>)[header] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
}

export function cloneQuestionsFromTemplate(subject: string) {
  return cloneTemplateQuestions(subject);
}
