import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { cloneTemplateQuestions, DEFAULT_VALIDITY_PLANS, seedDatabase, SUBJECT_LIBRARY, YEAR_OPTIONS } from "@/lib/seed";
import {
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

const DATA_DIR = path.join(process.cwd(), "data");
const SQLITE_PATH = path.join(DATA_DIR, "trinetra.sqlite");
const LEGACY_JSON_PATH = path.join(DATA_DIR, "trinetra-db.json");
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const REFERRAL_SIGNUP_BONUS = 10;
const DEFAULT_CONTRIBUTOR_SHARE = 60;
const HASH_PREFIX = "scrypt";
const DEMO_EMAILS = new Set(["student@trinetra.in", "contributor@trinetra.in"]);
const LIVE_EXAM_TTL_MS = 1000 * 90;

let database: DatabaseSync | null = null;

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

function isGateSubject(subject: string) {
  return SUBJECT_LIBRARY.includes(subject);
}

function toJson(value: unknown) {
  return JSON.stringify(value ?? null);
}

function fromJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string" || !value) {
    return fallback;
  }
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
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

function getDatabase() {
  if (database) {
    return database;
  }

  mkdirSync(DATA_DIR, { recursive: true });
  database = new DatabaseSync(SQLITE_PATH);
  database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      year TEXT,
      referral_code TEXT NOT NULL UNIQUE,
      referred_by_code TEXT,
      wallet_balance REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tests (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL,
      submission_policy TEXT NOT NULL DEFAULT 'both',
      question_source_type TEXT NOT NULL,
      answer_source_type TEXT NOT NULL,
      notes TEXT NOT NULL,
      created_at TEXT NOT NULL,
      availability_years_json TEXT NOT NULL,
      gate_syllabus_only INTEGER NOT NULL DEFAULT 1,
      asset_summary_json TEXT NOT NULL,
      questions_json TEXT NOT NULL,
      parse_summary_json TEXT
    );
    CREATE TABLE IF NOT EXISTS attempts (
      attempt_id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      test_title TEXT NOT NULL,
      student_name TEXT NOT NULL,
      roll_number TEXT,
      student_email TEXT,
      branch TEXT,
      section TEXT,
      registration_id TEXT,
      user_id TEXT,
      year TEXT NOT NULL,
      subject TEXT NOT NULL,
      score REAL NOT NULL,
      total_marks REAL NOT NULL,
      correct_count INTEGER NOT NULL,
      wrong_count INTEGER NOT NULL,
      skipped_count INTEGER NOT NULL,
      answered_count INTEGER NOT NULL,
      time_spent_seconds INTEGER NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL,
      submission_mode TEXT NOT NULL,
      ai_analysis_json TEXT NOT NULL,
      question_breakdown_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exam_registrations (
      id TEXT PRIMARY KEY,
      test_id TEXT NOT NULL,
      full_name TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      email TEXT NOT NULL,
      branch TEXT NOT NULL,
      section TEXT NOT NULL,
      status TEXT NOT NULL,
      session_token TEXT,
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      violation_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS exam_sessions (
      token TEXT PRIMARY KEY,
      registration_id TEXT NOT NULL,
      test_id TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      answers_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_saved_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exam_violations (
      id TEXT PRIMARY KEY,
      registration_id TEXT NOT NULL,
      test_id TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      type TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS exam_feedback (
      id TEXT PRIMARY KEY,
      registration_id TEXT NOT NULL,
      test_id TEXT NOT NULL,
      roll_number TEXT NOT NULL,
      difficulty_rating INTEGER NOT NULL,
      ui_rating INTEGER NOT NULL,
      calculator_rating INTEGER NOT NULL,
      issues TEXT,
      suggestions TEXT,
      submitted_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS live_exam_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      student_name TEXT NOT NULL,
      email TEXT NOT NULL,
      year TEXT NOT NULL,
      test_id TEXT NOT NULL,
      test_title TEXT NOT NULL,
      subject TEXT NOT NULL,
      started_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS feedback_entries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      rating INTEGER NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS test_series (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      subject TEXT NOT NULL,
      description TEXT NOT NULL,
      test_ids_json TEXT NOT NULL,
      created_by_user_id TEXT NOT NULL,
      contributor_user_id TEXT,
      listing_id TEXT,
      is_published INTEGER NOT NULL,
      allow_coupons INTEGER NOT NULL,
      coupon_required INTEGER NOT NULL DEFAULT 0,
      marketplace INTEGER NOT NULL,
      price_plans_json TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      value REAL NOT NULL,
      applicable_series_ids_json TEXT NOT NULL,
      active INTEGER NOT NULL,
      max_uses INTEGER NOT NULL,
      used_count INTEGER NOT NULL,
      expires_at TEXT,
      created_by_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      series_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      access_email TEXT NOT NULL,
      base_price REAL NOT NULL,
      discount_amount REAL NOT NULL,
      wallet_applied_amount REAL NOT NULL DEFAULT 0,
      final_price REAL NOT NULL,
      coupon_code TEXT,
      referral_benefit_amount REAL NOT NULL,
      contributor_earning_amount REAL NOT NULL,
      contributor_user_id TEXT,
      paid_at TEXT NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enrollments (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      series_id TEXT NOT NULL,
      plan_id TEXT NOT NULL,
      purchase_id TEXT NOT NULL,
      access_email TEXT NOT NULL,
      purchased_at TEXT NOT NULL,
      valid_until TEXT NOT NULL,
      status TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS referral_ledger (
      id TEXT PRIMARY KEY,
      referrer_user_id TEXT NOT NULL,
      referred_user_id TEXT NOT NULL,
      purchase_id TEXT NOT NULL,
      amount REAL NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS contributor_listings (
      id TEXT PRIMARY KEY,
      contributor_user_id TEXT NOT NULL,
      series_id TEXT NOT NULL,
      headline TEXT NOT NULL,
      description TEXT NOT NULL,
      revenue_share_percent REAL NOT NULL,
      status TEXT NOT NULL,
      admin_note TEXT,
      created_at TEXT NOT NULL
    );
  `);
  try {
    database.exec(`ALTER TABLE tests ADD COLUMN submission_policy TEXT NOT NULL DEFAULT 'both'`);
  } catch {}
  try {
    database.exec(`ALTER TABLE test_series ADD COLUMN coupon_required INTEGER NOT NULL DEFAULT 0`);
  } catch {}
  try {
    database.exec(`ALTER TABLE purchases ADD COLUMN wallet_applied_amount REAL NOT NULL DEFAULT 0`);
  } catch {}
  try {
    database.exec(`ALTER TABLE attempts ADD COLUMN roll_number TEXT`);
  } catch {}
  try {
    database.exec(`ALTER TABLE attempts ADD COLUMN student_email TEXT`);
  } catch {}
  try {
    database.exec(`ALTER TABLE attempts ADD COLUMN branch TEXT`);
  } catch {}
  try {
    database.exec(`ALTER TABLE attempts ADD COLUMN section TEXT`);
  } catch {}
  try {
    database.exec(`ALTER TABLE attempts ADD COLUMN registration_id TEXT`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_exam_reg_roll ON exam_registrations(roll_number)`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_exam_reg_test ON exam_registrations(test_id)`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_exam_reg_status ON exam_registrations(status)`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_attempts_roll ON attempts(roll_number)`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_attempts_test ON attempts(test_id)`);
  } catch {}
  try {
    database.exec(`CREATE INDEX IF NOT EXISTS idx_attempts_completed_at ON attempts(completed_at)`);
  } catch {}

  bootstrapDatabase(database);
  return database;
}

function bootstrapDatabase(db: DatabaseSync) {
  const imported = db.prepare("SELECT value FROM meta WHERE key = ?").get("legacy_import_complete") as { value?: string } | undefined;
  if (!imported?.value) {
    importLegacyJson(db);
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)").run("legacy_import_complete", "1");
  }

  const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  const forceReset = isTruthyEnv(process.env.TRINETRA_ADMIN_FORCE_RESET);
  const adminEmail = process.env.TRINETRA_ADMIN_EMAIL?.trim();
  const adminPassword = process.env.TRINETRA_ADMIN_PASSWORD;
  const adminName = process.env.TRINETRA_ADMIN_NAME || "Trinetra Admin";

  if (forceReset && adminEmail && adminPassword) {
    const existing = db.prepare("SELECT id FROM users WHERE role = 'admin' AND lower(email) = lower(?)").get(adminEmail) as { id?: string } | undefined;
    if (existing?.id) {
      db.prepare("UPDATE users SET password_hash = ?, name = ? WHERE id = ?").run(hashPassword(adminPassword), adminName, String(existing.id));
    } else {
      insertUser(db, {
        id: `user-${randomUUID()}`,
        email: adminEmail,
        password: hashPassword(adminPassword),
        name: adminName,
        role: "admin",
        referralCode: "TRIADMIN",
        walletBalance: 0,
        createdAt: nowIso()
      });
    }
    return;
  }

  if (adminCount.count === 0 && adminEmail && adminPassword) {
    insertUser(db, {
      id: `user-${randomUUID()}`,
      email: adminEmail,
      password: hashPassword(adminPassword),
      name: adminName,
      role: "admin",
      referralCode: "TRIADMIN",
      walletBalance: 0,
      createdAt: nowIso()
    });
  }
}

function isTruthyEnv(value: string | undefined) {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function importLegacyJson(db: DatabaseSync) {
  if (!existsSync(LEGACY_JSON_PATH)) {
    return;
  }

  const raw = JSON.parse(readFileSync(LEGACY_JSON_PATH, "utf8")) as Partial<Database>;
  const tests = Array.isArray(raw.tests) ? raw.tests : [];
  const users = Array.isArray(raw.users) ? raw.users : [];
  const attempts = Array.isArray(raw.attempts) ? raw.attempts : [];
  const series = Array.isArray(raw.testSeries) ? raw.testSeries : [];
  const coupons = Array.isArray(raw.coupons) ? raw.coupons : [];
  const purchases = Array.isArray(raw.purchases) ? raw.purchases : [];
  const enrollments = Array.isArray(raw.enrollments) ? raw.enrollments : [];
  const referralLedger = Array.isArray(raw.referralLedger) ? raw.referralLedger : [];
  const listings = Array.isArray(raw.contributorListings) ? raw.contributorListings : [];

  for (const legacyUser of users) {
    if (!legacyUser.email || DEMO_EMAILS.has(normalizeString(legacyUser.email))) {
      continue;
    }
    insertUser(db, {
      ...legacyUser,
      password: hashPassword(legacyUser.password),
      referralCode: legacyUser.referralCode || createReferralCode(legacyUser.name || "User", getAllUsers(db).map((user) => user.referralCode)),
      walletBalance: Number.isFinite(legacyUser.walletBalance) ? legacyUser.walletBalance : 0,
      createdAt: legacyUser.createdAt || nowIso()
    } as User);
  }

  for (const test of tests) {
    insertTest(db, normalizeTest(test));
  }

  for (const item of series) {
    insertSeries(db, normalizeSeries(item));
  }

  for (const item of coupons) {
    insertCoupon(db, normalizeCoupon(item));
  }

  for (const item of purchases) {
    insertPurchase(db, normalizePurchase(item));
  }

  for (const item of enrollments) {
    insertEnrollment(db, normalizeEnrollment(item));
  }

  for (const item of referralLedger) {
    db.prepare(`INSERT OR REPLACE INTO referral_ledger (id, referrer_user_id, referred_user_id, purchase_id, amount, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`)
      .run(item.id || `ledger-${randomUUID()}`, item.referrerUserId, item.referredUserId, item.purchaseId, item.amount || 0, item.createdAt || nowIso());
  }

  for (const item of listings) {
    db.prepare(`INSERT OR REPLACE INTO contributor_listings (id, contributor_user_id, series_id, headline, description, revenue_share_percent, status, admin_note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(item.id || `listing-${randomUUID()}`, item.contributorUserId, item.seriesId, item.headline || "Contributor series", item.description || "", item.revenueSharePercent || DEFAULT_CONTRIBUTOR_SHARE, item.status || "pending", item.adminNote || null, item.createdAt || nowIso());
  }

  for (const item of attempts) {
    insertAttempt(db, normalizeAttempt(item));
  }

  if (getTestsSync(db).length === 0) {
    const adminUserId = getAllUsers(db).find((user) => user.role === "admin")?.id || `user-${randomUUID()}`;
    for (const subject of ["Compiler Design", "Algorithms", "Engineering Mathematics", "Discrete Mathematics", "General Aptitude"]) {
      const test = normalizeTest({
        id: `seed-${subject.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        title: `${subject} Starter Mock`,
        subject,
        durationMinutes: 45,
        submissionPolicy: "both",
        questionSourceType: "manual",
        answerSourceType: "embedded",
        notes: `Seed starter test for ${subject}.`,
        availabilityYears: YEAR_OPTIONS,
        gateSyllabusOnly: true,
        assetSummary: { questionFiles: [], answerFiles: [], folderFiles: [] },
        questions: cloneTemplateQuestions(subject)
      });
      insertTest(db, test);
      insertSeries(db, {
        id: `series-${subject.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        title: `${subject} Premium Series`,
        subject,
        description: `${subject} starter series for GATE-oriented practice.`,
        testIds: [test.id],
        createdByUserId: adminUserId,
        isPublished: true,
        allowCoupons: true,
        couponRequired: true,
        marketplace: false,
        pricePlans: buildDefaultPlans(),
        tags: [subject.toLowerCase(), "gate"],
        createdAt: nowIso()
      });
    }
  }
}

function normalizeTest(test: Partial<Test>): Test {
  return {
    id: test.id || `test-${randomUUID()}`,
    title: test.title || "Untitled Test",
    subject: test.subject || "Compiler Design",
    durationMinutes: test.durationMinutes || 60,
    submissionPolicy: test.submissionPolicy || "both",
    questionSourceType: test.questionSourceType || "manual",
    answerSourceType: test.answerSourceType || "embedded",
    notes: test.notes || "",
    createdAt: test.createdAt || nowIso(),
    availabilityYears: yearList(test.availabilityYears),
    gateSyllabusOnly: test.gateSyllabusOnly ?? true,
    assetSummary: test.assetSummary || { questionFiles: [], answerFiles: [], folderFiles: [] },
    questions: Array.isArray(test.questions) ? test.questions : [],
    parseSummary: test.parseSummary
  };
}

function normalizeSeries(series: Partial<TestSeries>): TestSeries {
  return {
    id: series.id || `series-${randomUUID()}`,
    title: series.title || "Untitled Series",
    subject: series.subject || "Compiler Design",
    description: series.description || "",
    testIds: dedupe(series.testIds || []),
    createdByUserId: series.createdByUserId || "",
    contributorUserId: series.contributorUserId,
    listingId: series.listingId,
    isPublished: series.isPublished ?? true,
    allowCoupons: series.allowCoupons ?? true,
    couponRequired: series.couponRequired ?? series.allowCoupons ?? false,
    marketplace: series.marketplace ?? false,
    pricePlans: series.pricePlans?.length ? clone(series.pricePlans) : buildDefaultPlans(),
    tags: series.tags || [],
    createdAt: series.createdAt || nowIso()
  };
}

function normalizeCoupon(coupon: Partial<Coupon>): Coupon {
  return {
    id: coupon.id || `coupon-${randomUUID()}`,
    code: (coupon.code || `TRI${Math.random().toString(36).slice(2, 8)}`).toUpperCase(),
    type: coupon.type || "percent",
    value: coupon.value || 0,
    applicableSeriesIds: coupon.applicableSeriesIds || [],
    active: coupon.active ?? true,
    maxUses: coupon.maxUses || 100,
    usedCount: coupon.usedCount || 0,
    expiresAt: coupon.expiresAt,
    createdByUserId: coupon.createdByUserId || "",
    createdAt: coupon.createdAt || nowIso()
  };
}

function normalizePurchase(purchase: Partial<Purchase>): Purchase {
  return {
    id: purchase.id || `purchase-${randomUUID()}`,
    userId: purchase.userId || "",
    seriesId: purchase.seriesId || "",
    planId: purchase.planId || "",
    accessEmail: purchase.accessEmail || "",
    basePrice: purchase.basePrice || 0,
    discountAmount: purchase.discountAmount || 0,
    walletAppliedAmount: purchase.walletAppliedAmount || 0,
    finalPrice: purchase.finalPrice || 0,
    couponCode: purchase.couponCode,
    referralBenefitAmount: purchase.referralBenefitAmount || 0,
    contributorEarningAmount: purchase.contributorEarningAmount || 0,
    contributorUserId: purchase.contributorUserId,
    paidAt: purchase.paidAt || nowIso(),
    status: purchase.status || "paid"
  };
}

function normalizeEnrollment(enrollment: Partial<Enrollment>): Enrollment {
  return {
    id: enrollment.id || `enrollment-${randomUUID()}`,
    userId: enrollment.userId || "",
    seriesId: enrollment.seriesId || "",
    planId: enrollment.planId || "",
    purchaseId: enrollment.purchaseId || "",
    accessEmail: enrollment.accessEmail || "",
    purchasedAt: enrollment.purchasedAt || nowIso(),
    validUntil: enrollment.validUntil || nowIso(),
    status: enrollment.status || "active"
  };
}

function normalizeAttempt(attempt: Partial<AttemptRecord>): AttemptRecord {
  return {
    attemptId: attempt.attemptId || `attempt-${randomUUID()}`,
    testId: attempt.testId || "",
    testTitle: attempt.testTitle || "",
    studentName: attempt.studentName || "Student",
    rollNumber: attempt.rollNumber,
    studentEmail: attempt.studentEmail,
    branch: attempt.branch,
    section: attempt.section,
    registrationId: attempt.registrationId,
    userId: attempt.userId,
    year: (attempt.year as AcademicYear) || "1st Year",
    subject: attempt.subject || "",
    score: attempt.score || 0,
    totalMarks: attempt.totalMarks || 0,
    correctCount: attempt.correctCount || 0,
    wrongCount: attempt.wrongCount || 0,
    skippedCount: attempt.skippedCount || 0,
    answeredCount: attempt.answeredCount ?? (attempt.correctCount || 0) + (attempt.wrongCount || 0),
    timeSpentSeconds: attempt.timeSpentSeconds || 0,
    startedAt: attempt.startedAt || nowIso(),
    completedAt: attempt.completedAt || nowIso(),
    submissionMode: attempt.submissionMode || "manual",
    aiAnalysis: attempt.aiAnalysis || [],
    questionBreakdown: attempt.questionBreakdown || []
  };
}

function insertUser(db: DatabaseSync, user: User) {
  db.prepare(`INSERT OR REPLACE INTO users (id, email, password_hash, name, role, year, referral_code, referred_by_code, wallet_balance, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(user.id, user.email, hashPassword(user.password), user.name, user.role, user.year || null, user.referralCode, user.referredByCode || null, user.walletBalance || 0, user.createdAt || nowIso());
}

function insertTest(db: DatabaseSync, test: Test) {
  db.prepare(`INSERT OR REPLACE INTO tests (id, title, subject, duration_minutes, submission_policy, question_source_type, answer_source_type, notes, created_at, availability_years_json, gate_syllabus_only, asset_summary_json, questions_json, parse_summary_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(test.id, test.title, test.subject, test.durationMinutes, test.submissionPolicy, test.questionSourceType, test.answerSourceType, test.notes, test.createdAt, toJson(yearList(test.availabilityYears)), test.gateSyllabusOnly ? 1 : 0, toJson(test.assetSummary), toJson(test.questions), test.parseSummary ? toJson(test.parseSummary) : null);
}

function insertSeries(db: DatabaseSync, series: TestSeries) {
  db.prepare(`INSERT OR REPLACE INTO test_series (id, title, subject, description, test_ids_json, created_by_user_id, contributor_user_id, listing_id, is_published, allow_coupons, coupon_required, marketplace, price_plans_json, tags_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(series.id, series.title, series.subject, series.description, toJson(series.testIds), series.createdByUserId, series.contributorUserId || null, series.listingId || null, series.isPublished ? 1 : 0, series.allowCoupons ? 1 : 0, series.couponRequired ? 1 : 0, series.marketplace ? 1 : 0, toJson(series.pricePlans), toJson(series.tags), series.createdAt);
}

function insertCoupon(db: DatabaseSync, coupon: Coupon) {
  db.prepare(`INSERT OR REPLACE INTO coupons (id, code, type, value, applicable_series_ids_json, active, max_uses, used_count, expires_at, created_by_user_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(coupon.id, coupon.code, coupon.type, coupon.value, toJson(coupon.applicableSeriesIds), coupon.active ? 1 : 0, coupon.maxUses, coupon.usedCount, coupon.expiresAt || null, coupon.createdByUserId, coupon.createdAt);
}

function insertPurchase(db: DatabaseSync, purchase: Purchase) {
  db.prepare(`INSERT OR REPLACE INTO purchases (id, user_id, series_id, plan_id, access_email, base_price, discount_amount, wallet_applied_amount, final_price, coupon_code, referral_benefit_amount, contributor_earning_amount, contributor_user_id, paid_at, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(purchase.id, purchase.userId, purchase.seriesId, purchase.planId, purchase.accessEmail, purchase.basePrice, purchase.discountAmount, purchase.walletAppliedAmount, purchase.finalPrice, purchase.couponCode || null, purchase.referralBenefitAmount, purchase.contributorEarningAmount, purchase.contributorUserId || null, purchase.paidAt, purchase.status);
}

function insertEnrollment(db: DatabaseSync, enrollment: Enrollment) {
  db.prepare(`INSERT OR REPLACE INTO enrollments (id, user_id, series_id, plan_id, purchase_id, access_email, purchased_at, valid_until, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(enrollment.id, enrollment.userId, enrollment.seriesId, enrollment.planId, enrollment.purchaseId, enrollment.accessEmail, enrollment.purchasedAt, enrollment.validUntil, enrollment.status);
}

function insertAttempt(db: DatabaseSync, attempt: AttemptRecord) {
  db.prepare(`INSERT OR REPLACE INTO attempts (attempt_id, test_id, test_title, student_name, roll_number, student_email, branch, section, registration_id, user_id, year, subject, score, total_marks, correct_count, wrong_count, skipped_count, answered_count, time_spent_seconds, started_at, completed_at, submission_mode, ai_analysis_json, question_breakdown_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      attempt.attemptId,
      attempt.testId,
      attempt.testTitle,
      attempt.studentName,
      attempt.rollNumber || null,
      attempt.studentEmail || null,
      attempt.branch || null,
      attempt.section || null,
      attempt.registrationId || null,
      attempt.userId || null,
      attempt.year,
      attempt.subject,
      attempt.score,
      attempt.totalMarks,
      attempt.correctCount,
      attempt.wrongCount,
      attempt.skippedCount,
      attempt.answeredCount,
      attempt.timeSpentSeconds,
      attempt.startedAt,
      attempt.completedAt,
      attempt.submissionMode,
      toJson(attempt.aiAnalysis),
      toJson(attempt.questionBreakdown)
    );
}

function mapUser(row: Record<string, unknown>): User {
  return {
    id: String(row.id),
    email: String(row.email),
    password: String(row.password_hash),
    name: String(row.name),
    role: row.role as User["role"],
    year: row.year as AcademicYear | undefined,
    referralCode: String(row.referral_code),
    referredByCode: row.referred_by_code ? String(row.referred_by_code) : undefined,
    walletBalance: Number(row.wallet_balance || 0),
    createdAt: String(row.created_at)
  };
}

function mapTest(row: Record<string, unknown>): Test {
  return {
    id: String(row.id),
    title: String(row.title),
    subject: String(row.subject),
    durationMinutes: Number(row.duration_minutes),
    submissionPolicy: ((row.submission_policy as Test["submissionPolicy"]) || "both"),
    questionSourceType: row.question_source_type as Test["questionSourceType"],
    answerSourceType: row.answer_source_type as Test["answerSourceType"],
    notes: String(row.notes),
    createdAt: String(row.created_at),
    availabilityYears: fromJson<AcademicYear[]>(row.availability_years_json, YEAR_OPTIONS),
    gateSyllabusOnly: Boolean(row.gate_syllabus_only),
    assetSummary: fromJson<Test["assetSummary"]>(row.asset_summary_json, { questionFiles: [], answerFiles: [], folderFiles: [] }),
    questions: fromJson(row.questions_json, []),
    parseSummary: row.parse_summary_json ? fromJson(row.parse_summary_json, undefined) : undefined
  };
}

function mapSeries(row: Record<string, unknown>): TestSeries {
  return {
    id: String(row.id),
    title: String(row.title),
    subject: String(row.subject),
    description: String(row.description),
    testIds: fromJson<string[]>(row.test_ids_json, []),
    createdByUserId: String(row.created_by_user_id),
    contributorUserId: row.contributor_user_id ? String(row.contributor_user_id) : undefined,
    listingId: row.listing_id ? String(row.listing_id) : undefined,
    isPublished: Boolean(row.is_published),
    allowCoupons: Boolean(row.allow_coupons),
    couponRequired: Boolean(row.coupon_required),
    marketplace: Boolean(row.marketplace),
    pricePlans: fromJson<ValidityPlan[]>(row.price_plans_json, buildDefaultPlans()),
    tags: fromJson<string[]>(row.tags_json, []),
    createdAt: String(row.created_at)
  };
}

function mapCoupon(row: Record<string, unknown>): Coupon {
  return {
    id: String(row.id),
    code: String(row.code),
    type: row.type as Coupon["type"],
    value: Number(row.value),
    applicableSeriesIds: fromJson<string[]>(row.applicable_series_ids_json, []),
    active: Boolean(row.active),
    maxUses: Number(row.max_uses),
    usedCount: Number(row.used_count),
    expiresAt: row.expires_at ? String(row.expires_at) : undefined,
    createdByUserId: String(row.created_by_user_id),
    createdAt: String(row.created_at)
  };
}

function mapPurchase(row: Record<string, unknown>): Purchase {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    seriesId: String(row.series_id),
    planId: String(row.plan_id),
    accessEmail: String(row.access_email),
    basePrice: Number(row.base_price),
    discountAmount: Number(row.discount_amount),
    walletAppliedAmount: Number(row.wallet_applied_amount || 0),
    finalPrice: Number(row.final_price),
    couponCode: row.coupon_code ? String(row.coupon_code) : undefined,
    referralBenefitAmount: Number(row.referral_benefit_amount),
    contributorEarningAmount: Number(row.contributor_earning_amount),
    contributorUserId: row.contributor_user_id ? String(row.contributor_user_id) : undefined,
    paidAt: String(row.paid_at),
    status: row.status as Purchase["status"]
  };
}

function mapEnrollment(row: Record<string, unknown>): Enrollment {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    seriesId: String(row.series_id),
    planId: String(row.plan_id),
    purchaseId: String(row.purchase_id),
    accessEmail: String(row.access_email),
    purchasedAt: String(row.purchased_at),
    validUntil: String(row.valid_until),
    status: row.status as Enrollment["status"]
  };
}

function mapAttempt(row: Record<string, unknown>): AttemptRecord {
  return {
    attemptId: String(row.attempt_id),
    testId: String(row.test_id),
    testTitle: String(row.test_title),
    studentName: String(row.student_name),
    rollNumber: row.roll_number ? String(row.roll_number) : undefined,
    studentEmail: row.student_email ? String(row.student_email) : undefined,
    branch: row.branch ? String(row.branch) : undefined,
    section: row.section ? String(row.section) : undefined,
    registrationId: row.registration_id ? String(row.registration_id) : undefined,
    userId: row.user_id ? String(row.user_id) : undefined,
    year: row.year as AcademicYear,
    subject: String(row.subject),
    score: Number(row.score),
    totalMarks: Number(row.total_marks),
    correctCount: Number(row.correct_count),
    wrongCount: Number(row.wrong_count),
    skippedCount: Number(row.skipped_count),
    answeredCount: Number(row.answered_count),
    timeSpentSeconds: Number(row.time_spent_seconds),
    startedAt: String(row.started_at),
    completedAt: String(row.completed_at),
    submissionMode: row.submission_mode as AttemptRecord["submissionMode"],
    aiAnalysis: fromJson(row.ai_analysis_json, []),
    questionBreakdown: fromJson(row.question_breakdown_json, [])
  };
}

function mapExamRegistration(row: Record<string, unknown>): ExamRegistration {
  return {
    id: String(row.id),
    testId: String(row.test_id),
    fullName: String(row.full_name),
    rollNumber: String(row.roll_number),
    email: String(row.email),
    branch: String(row.branch),
    section: String(row.section),
    status: row.status as ExamRegistration["status"],
    sessionToken: row.session_token ? String(row.session_token) : undefined,
    createdAt: String(row.created_at),
    startedAt: row.started_at ? String(row.started_at) : undefined,
    completedAt: row.completed_at ? String(row.completed_at) : undefined,
    violationCount: Number(row.violation_count || 0)
  };
}

function mapExamSession(row: Record<string, unknown>): ExamSession {
  return {
    token: String(row.token),
    registrationId: String(row.registration_id),
    testId: String(row.test_id),
    rollNumber: String(row.roll_number),
    answers: fromJson(row.answers_json, {}),
    createdAt: String(row.created_at),
    lastSavedAt: String(row.last_saved_at)
  };
}

function mapExamViolation(row: Record<string, unknown>): ExamViolation {
  return {
    id: String(row.id),
    registrationId: String(row.registration_id),
    testId: String(row.test_id),
    rollNumber: String(row.roll_number),
    type: row.type as ExamViolation["type"],
    createdAt: String(row.created_at)
  };
}

function mapExamFeedback(row: Record<string, unknown>): ExamFeedback {
  return {
    id: String(row.id),
    registrationId: String(row.registration_id),
    testId: String(row.test_id),
    rollNumber: String(row.roll_number),
    difficultyRating: Number(row.difficulty_rating),
    uiRating: Number(row.ui_rating),
    calculatorRating: Number(row.calculator_rating),
    issues: row.issues ? String(row.issues) : undefined,
    suggestions: row.suggestions ? String(row.suggestions) : undefined,
    submittedAt: String(row.submitted_at)
  };
}

function mapLiveExamSession(row: Record<string, unknown>): LiveExamSession {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    studentName: String(row.student_name),
    email: String(row.email),
    year: row.year as AcademicYear,
    testId: String(row.test_id),
    testTitle: String(row.test_title),
    subject: String(row.subject),
    startedAt: String(row.started_at),
    lastSeenAt: String(row.last_seen_at)
  };
}

function mapFeedbackEntry(row: Record<string, unknown>): FeedbackEntry {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: (String(row.role) as FeedbackEntry["role"]) || "other",
    rating: Number(row.rating || 5),
    message: String(row.message),
    createdAt: String(row.created_at)
  };
}

function getAllUsers(db = getDatabase()) {
  return db.prepare("SELECT * FROM users ORDER BY created_at DESC").all().map((row) => mapUser(row as Record<string, unknown>));
}

function getTestsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM tests ORDER BY created_at DESC").all().map((row) => mapTest(row as Record<string, unknown>));
}

function getSeriesSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM test_series ORDER BY created_at DESC").all().map((row) => mapSeries(row as Record<string, unknown>));
}

function getCouponsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM coupons ORDER BY created_at DESC").all().map((row) => mapCoupon(row as Record<string, unknown>));
}

function getPurchasesSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM purchases ORDER BY paid_at DESC").all().map((row) => mapPurchase(row as Record<string, unknown>));
}

function getEnrollmentsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM enrollments ORDER BY purchased_at DESC").all().map((row) => mapEnrollment(row as Record<string, unknown>));
}

function getAttemptsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM attempts ORDER BY completed_at DESC").all().map((row) => mapAttempt(row as Record<string, unknown>));
}

function pruneLiveExamSessions(db = getDatabase()) {
  const cutoff = new Date(Date.now() - LIVE_EXAM_TTL_MS).toISOString();
  db.prepare("DELETE FROM live_exam_sessions WHERE last_seen_at < ?").run(cutoff);
}

function getLiveExamSessionsSync(db = getDatabase()) {
  pruneLiveExamSessions(db);
  return db.prepare("SELECT * FROM live_exam_sessions ORDER BY last_seen_at DESC").all().map((row) => mapLiveExamSession(row as Record<string, unknown>));
}

function getFeedbackEntriesSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM feedback_entries ORDER BY created_at DESC").all().map((row) => mapFeedbackEntry(row as Record<string, unknown>));
}

function getExamRegistrationsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM exam_registrations ORDER BY created_at DESC").all().map((row) => mapExamRegistration(row as Record<string, unknown>));
}

function getExamSessionsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM exam_sessions ORDER BY last_saved_at DESC").all().map((row) => mapExamSession(row as Record<string, unknown>));
}

function getExamViolationsSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM exam_violations ORDER BY created_at DESC").all().map((row) => mapExamViolation(row as Record<string, unknown>));
}

function getExamFeedbackSync(db = getDatabase()) {
  return db.prepare("SELECT * FROM exam_feedback ORDER BY submitted_at DESC").all().map((row) => mapExamFeedback(row as Record<string, unknown>));
}

export async function readDb(): Promise<Database> {
  const db = getDatabase();
  const subjects = dedupe([...SUBJECT_LIBRARY, ...getTestsSync(db).map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
  const referralLedger = db.prepare("SELECT * FROM referral_ledger ORDER BY created_at DESC").all().map((row) => ({
    id: String((row as Record<string, unknown>).id),
    referrerUserId: String((row as Record<string, unknown>).referrer_user_id),
    referredUserId: String((row as Record<string, unknown>).referred_user_id),
    purchaseId: String((row as Record<string, unknown>).purchase_id),
    amount: Number((row as Record<string, unknown>).amount),
    createdAt: String((row as Record<string, unknown>).created_at)
  }));
  const contributorListings = db.prepare("SELECT * FROM contributor_listings ORDER BY created_at DESC").all().map((row) => ({
    id: String((row as Record<string, unknown>).id),
    contributorUserId: String((row as Record<string, unknown>).contributor_user_id),
    seriesId: String((row as Record<string, unknown>).series_id),
    headline: String((row as Record<string, unknown>).headline),
    description: String((row as Record<string, unknown>).description),
    revenueSharePercent: Number((row as Record<string, unknown>).revenue_share_percent),
    status: (row as Record<string, unknown>).status as ContributorListing["status"],
    adminNote: (row as Record<string, unknown>).admin_note ? String((row as Record<string, unknown>).admin_note) : undefined,
    createdAt: String((row as Record<string, unknown>).created_at)
  }));

  return {
    subjects,
    tests: getTestsSync(db),
    attempts: getAttemptsSync(db),
    examRegistrations: getExamRegistrationsSync(db),
    examSessions: getExamSessionsSync(db),
    examViolations: getExamViolationsSync(db),
    examFeedback: getExamFeedbackSync(db),
    liveExamSessions: getLiveExamSessionsSync(db),
    feedbackEntries: getFeedbackEntriesSync(db),
    users: getAllUsers(db),
    sessions: db.prepare("SELECT * FROM sessions ORDER BY created_at DESC").all().map((row) => ({
      token: String((row as Record<string, unknown>).token),
      userId: String((row as Record<string, unknown>).user_id),
      role: (row as Record<string, unknown>).role as SessionRecord["role"],
      createdAt: String((row as Record<string, unknown>).created_at),
      expiresAt: String((row as Record<string, unknown>).expires_at)
    })),
    testSeries: getSeriesSync(db),
    coupons: getCouponsSync(db),
    purchases: getPurchasesSync(db),
    enrollments: getEnrollmentsSync(db),
    referralLedger,
    contributorListings
  };
}

export async function writeDb(): Promise<void> {
  getDatabase();
}

function getActiveEnrollment(database: Database, userId: string, seriesId: string) {
  const now = Date.now();
  return database.enrollments.find((enrollment) => enrollment.userId === userId && enrollment.seriesId === seriesId && new Date(enrollment.validUntil).getTime() > now);
}

function ensureSeriesForTest(db: DatabaseSync, test: Test) {
  const users = getAllUsers(db);
  const adminUserId = users.find((user) => user.role === "admin")?.id;
  if (!adminUserId) {
    return;
  }
  const series = getSeriesSync(db).find((item) => item.subject === test.subject && item.createdByUserId === adminUserId);
  if (series) {
    if (!series.testIds.includes(test.id)) {
      series.testIds.push(test.id);
      insertSeries(db, series);
    }
    return;
  }

  insertSeries(db, {
    id: `series-${test.subject.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
    title: `${test.subject} Premium Series`,
    subject: test.subject,
    description: `${test.subject} paid series generated from uploaded tests.`,
    testIds: [test.id],
    createdByUserId: adminUserId,
    isPublished: true,
    allowCoupons: true,
    couponRequired: true,
    marketplace: false,
    pricePlans: buildDefaultPlans(),
    tags: [test.subject.toLowerCase(), "gate"],
    createdAt: nowIso()
  });
}

export async function getTests(filters: TestFilters = {}): Promise<Test[]> {
  const tests = getTestsSync();
  const search = filters.search?.trim().toLowerCase();
  return tests.filter((test) => {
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
  return getTestsSync().find((test) => test.id === testId);
}

export async function getSubjects(): Promise<string[]> {
  return dedupe([...SUBJECT_LIBRARY, ...getTestsSync().map((test) => test.subject)]).sort((a, b) => a.localeCompare(b));
}

export async function authenticateAdmin(payload: AdminLoginPayload): Promise<User | null> {
  if (!payload.email || !payload.password) {
    return null;
  }
  return getAllUsers().find((user) => user.role === "admin" && normalizeString(user.email) === normalizeString(payload.email || "") && verifyPassword(payload.password || "", user.password)) ?? null;
}

export async function registerUser(payload: StudentRegisterPayload): Promise<User> {
  const db = getDatabase();
  const users = getAllUsers(db);
  if (users.some((user) => normalizeString(user.email) === normalizeString(payload.email))) {
    throw new Error("Email is already registered.");
  }

  const referralCandidate = payload.referredByCode?.trim().toUpperCase();
  if (referralCandidate && !users.some((user) => user.referralCode === referralCandidate)) {
    throw new Error("Referral code not found.");
  }

  const referrer = referralCandidate ? users.find((item) => item.referralCode === referralCandidate) : undefined;
  const user: User = {
    id: `user-${randomUUID()}`,
    email: payload.email.trim(),
    password: hashPassword(payload.password),
    name: payload.name.trim(),
    role: payload.role,
    year: payload.year,
    referralCode: createReferralCode(payload.name, users.map((item) => item.referralCode)),
    referredByCode: referralCandidate,
    walletBalance: referrer ? REFERRAL_SIGNUP_BONUS : 0,
    createdAt: nowIso()
  };

  insertUser(db, user);
  if (referrer) {
    insertUser(db, { ...referrer, walletBalance: roundCurrency(referrer.walletBalance + REFERRAL_SIGNUP_BONUS) });
    db.prepare("INSERT INTO referral_ledger (id, referrer_user_id, referred_user_id, purchase_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`ledger-${randomUUID()}`, referrer.id, user.id, `signup-bonus-${user.id}`, REFERRAL_SIGNUP_BONUS, user.createdAt);
    db.prepare("INSERT INTO referral_ledger (id, referrer_user_id, referred_user_id, purchase_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`ledger-${randomUUID()}`, user.id, referrer.id, `signup-bonus-${user.id}`, REFERRAL_SIGNUP_BONUS, user.createdAt);
  }
  return mapUser(db.prepare("SELECT * FROM users WHERE id = ?").get(user.id) as Record<string, unknown>);
}

export async function authenticateUser(payload: StudentAuthPayload): Promise<User | null> {
  return getAllUsers().find((user) => user.role !== "admin" && normalizeString(user.email) === normalizeString(payload.email) && verifyPassword(payload.password, user.password)) ?? null;
}

export async function authenticateOrCreateGoogleUser(payload: { email: string; name: string; year?: AcademicYear; role?: "student" | "contributor"; referredByCode?: string }): Promise<User> {
  const db = getDatabase();
  const users = getAllUsers(db);
  const existing = users.find((user) => normalizeString(user.email) === normalizeString(payload.email));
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
  if (referralCandidate && !users.some((user) => user.referralCode === referralCandidate)) {
    throw new Error("Referral code not found.");
  }

  const referrer = referralCandidate ? users.find((item) => item.referralCode === referralCandidate) : undefined;
  const user: User = {
    id: `user-${randomUUID()}`,
    email: payload.email.trim(),
    password: hashPassword(randomUUID()),
    name: payload.name.trim(),
    role: payload.role,
    year: payload.year,
    referralCode: createReferralCode(payload.name, users.map((item) => item.referralCode)),
    referredByCode: referralCandidate,
    walletBalance: referrer ? REFERRAL_SIGNUP_BONUS : 0,
    createdAt: nowIso()
  };

  insertUser(db, user);
  if (referrer) {
    insertUser(db, { ...referrer, walletBalance: roundCurrency(referrer.walletBalance + REFERRAL_SIGNUP_BONUS) });
    db.prepare("INSERT INTO referral_ledger (id, referrer_user_id, referred_user_id, purchase_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`ledger-${randomUUID()}`, referrer.id, user.id, `signup-bonus-${user.id}`, REFERRAL_SIGNUP_BONUS, user.createdAt);
    db.prepare("INSERT INTO referral_ledger (id, referrer_user_id, referred_user_id, purchase_id, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(`ledger-${randomUUID()}`, user.id, referrer.id, `signup-bonus-${user.id}`, REFERRAL_SIGNUP_BONUS, user.createdAt);
  }
  return mapUser(db.prepare("SELECT * FROM users WHERE id = ?").get(user.id) as Record<string, unknown>);
}

export async function createSession(user: User): Promise<SessionRecord> {
  const db = getDatabase();
  db.prepare("DELETE FROM sessions WHERE user_id = ? AND role = ?").run(user.id, user.role);
  const session: SessionRecord = {
    token: randomUUID(),
    userId: user.id,
    role: user.role,
    createdAt: nowIso(),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString()
  };
  db.prepare("INSERT INTO sessions (token, user_id, role, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").run(session.token, session.userId, session.role, session.createdAt, session.expiresAt);
  return session;
}

export async function getSessionUser(token?: string | null, expectedRole?: User["role"] | User["role"][]): Promise<User | null> {
  if (!token) {
    return null;
  }
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM sessions WHERE token = ?").get(token) as Record<string, unknown> | undefined;
  if (!row) {
    return null;
  }
  if (new Date(String(row.expires_at)).getTime() <= Date.now()) {
    db.prepare("DELETE FROM sessions WHERE token = ?").run(token);
    return null;
  }
  const userRow = db.prepare("SELECT * FROM users WHERE id = ?").get(String(row.user_id)) as Record<string, unknown> | undefined;
  if (!userRow) {
    return null;
  }
  const user = mapUser(userRow);
  if (!expectedRole) {
    return user;
  }
  const roles = Array.isArray(expectedRole) ? expectedRole : [expectedRole];
  return roles.includes(user.role) ? user : null;
}

export async function destroySession(token?: string | null): Promise<void> {
  if (!token) {
    return;
  }
  getDatabase().prepare("DELETE FROM sessions WHERE token = ?").run(token);
}

export async function createTest(payload: AdminTestPayload): Promise<Test> {
  const db = getDatabase();
  const test = normalizeTest({
    ...payload,
    id: `test-${Date.now()}-${randomUUID().slice(0, 8)}`,
    createdAt: nowIso(),
    questions: payload.questions.length > 0 ? payload.questions : cloneTemplateQuestions(payload.subject),
    gateSyllabusOnly: payload.gateSyllabusOnly,
    availabilityYears: yearList(payload.availabilityYears),
    submissionPolicy: payload.submissionPolicy
  });
  insertTest(db, test);
  ensureSeriesForTest(db, test);
  return test;
}

export async function createManyTests(payloads: AdminTestPayload[]): Promise<Test[]> {
  const tests: Test[] = [];
  for (const payload of payloads) {
    tests.push(await createTest(payload));
  }
  return tests;
}

export async function updateTest(payload: AdminTestUpdatePayload): Promise<Test> {
  const db = getDatabase();
  const existing = await getTestById(payload.testId);
  if (!existing) {
    throw new Error("Test not found");
  }
  const updated: Test = {
    ...existing,
    notes: payload.notes,
    questions: payload.questions,
    parseSummary: {
      source: "manual",
      parsedQuestionCount: payload.questions.length,
      answerCoverage: payload.questions.length > 0 ? 1 : 0,
      warnings: []
    }
  };
  insertTest(db, updated);
  return updated;
}

export async function deleteTest(testId: string): Promise<void> {
  const db = getDatabase();
  db.prepare("DELETE FROM attempts WHERE test_id = ?").run(testId);
  db.prepare("DELETE FROM tests WHERE id = ?").run(testId);
  for (const series of getSeriesSync(db)) {
    if (series.testIds.includes(testId)) {
      const next = series.testIds.filter((item) => item !== testId);
      if (next.length === 0) {
        await deleteSeries(series.id);
      } else {
        insertSeries(db, { ...series, testIds: next });
      }
    }
  }
}

export async function deleteSeries(seriesId: string): Promise<void> {
  const db = getDatabase();
  db.prepare("DELETE FROM purchases WHERE series_id = ?").run(seriesId);
  db.prepare("DELETE FROM enrollments WHERE series_id = ?").run(seriesId);
  db.prepare("DELETE FROM contributor_listings WHERE series_id = ?").run(seriesId);
  db.prepare("DELETE FROM test_series WHERE id = ?").run(seriesId);
  for (const coupon of getCouponsSync(db)) {
    if (coupon.applicableSeriesIds.includes(seriesId)) {
      insertCoupon(db, { ...coupon, applicableSeriesIds: coupon.applicableSeriesIds.filter((item) => item !== seriesId) });
    }
  }
}

export async function getCatalogSeriesViews(userId?: string, filters: TestFilters = {}): Promise<CatalogSeriesView[]> {
  const db = getDatabase();
  const database = await readDb();
  const search = filters.search?.trim().toLowerCase();
  const user = userId ? getAllUsers(db).find((item) => item.id === userId) : undefined;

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
      const tests = series.testIds.map((id) => database.tests.find((test) => test.id === id)).filter((test): test is Test => Boolean(test)).filter((test) => test.questions.length > 0 && includesYear(test, user?.year));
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
  const db = getDatabase();
  const series = normalizeSeries({
    id: `series-${randomUUID()}`,
    ...payload,
    createdByUserId,
    createdAt: nowIso()
  });
  insertSeries(db, series);
  return series;
}

export async function createCoupon(payload: CreateCouponPayload, createdByUserId: string): Promise<Coupon> {
  const db = getDatabase();
  const existing = getCouponsSync(db).find((item) => item.code === payload.code.trim().toUpperCase());
  if (existing) {
    throw new Error("Coupon code already exists.");
  }
  const coupon = normalizeCoupon({
    id: `coupon-${randomUUID()}`,
    ...payload,
    code: payload.code.trim().toUpperCase(),
    createdByUserId,
    createdAt: nowIso(),
    usedCount: 0
  });
  insertCoupon(db, coupon);
  return coupon;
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
  const db = getDatabase();
  const database = await readDb();
  const { user, series, plan, coupon, basePrice, discountAmount, walletAppliedAmount, finalPrice, contributorEarningAmount, referralBenefitAmount } = await calculatePurchase(userId, payload);

  const purchase = normalizePurchase({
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
  });

  const existingEnrollment = database.enrollments.find((item) => item.userId === user.id && item.seriesId === series.id);
  const startingPoint = existingEnrollment && new Date(existingEnrollment.validUntil).getTime() > Date.now() ? new Date(existingEnrollment.validUntil) : new Date();
  const enrollment = normalizeEnrollment(existingEnrollment ? {
    ...existingEnrollment,
    planId: plan.id,
    purchaseId: purchase.id,
    accessEmail: user.email,
    purchasedAt: purchase.paidAt,
    validUntil: addMonths(startingPoint, plan.durationMonths).toISOString(),
    status: "active"
  } : {
    id: `enrollment-${randomUUID()}`,
    userId: user.id,
    seriesId: series.id,
    planId: plan.id,
    purchaseId: purchase.id,
    accessEmail: user.email,
    purchasedAt: purchase.paidAt,
    validUntil: addMonths(startingPoint, plan.durationMonths).toISOString(),
    status: "active"
  });

  insertPurchase(db, purchase);
  insertEnrollment(db, enrollment);
  if (walletAppliedAmount > 0) {
    insertUser(db, { ...user, walletBalance: roundCurrency(Math.max(0, user.walletBalance - walletAppliedAmount)) });
  }

  if (coupon) {
    insertCoupon(db, { ...coupon, usedCount: coupon.usedCount + 1 });
  }
  if (series.contributorUserId && contributorEarningAmount > 0) {
    const contributor = database.users.find((item) => item.id === series.contributorUserId);
    if (contributor) {
      insertUser(db, { ...contributor, walletBalance: roundCurrency(contributor.walletBalance + contributorEarningAmount) });
    }
  }

  return { purchase, enrollment };
}

export async function getStudentAttempts(userId: string, subject?: string) {
  return getAttemptsSync().filter((attempt) => attempt.userId === userId && (!subject || attempt.subject === subject));
}

export async function submitAttempt(payload: SubmitAttemptPayload) {
  const database = await readDb();
  const test = database.tests.find((item) => item.id === payload.testId);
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
    const series = database.testSeries.find((item) => item.testIds.includes(test.id));
    if (series && !getActiveEnrollment(database, payload.userId, series.id)) {
      throw new Error("This test is locked. Purchase or renew the test series first.");
    }
  }
  const attempt = evaluateAttempt(test, payload);
  const db = getDatabase();
  insertAttempt(db, attempt);
  if (payload.userId) {
    db.prepare("DELETE FROM live_exam_sessions WHERE user_id = ? AND test_id = ?").run(payload.userId, payload.testId);
  }
  return attempt;
}

export async function registerExamCandidate(payload: {
  testId: string;
  fullName: string;
  rollNumber: string;
  email: string;
  branch: string;
  section: string;
}) {
  const db = getDatabase();
  const existingRow = db.prepare("SELECT * FROM exam_registrations WHERE test_id = ? AND roll_number = ?")
    .get(payload.testId, payload.rollNumber) as Record<string, unknown> | undefined;
  if (existingRow && String(existingRow.status) === "completed") {
    throw new Error("You have already completed this exam.");
  }

  const token = existingRow?.session_token ? String(existingRow.session_token) : `exam-${randomUUID()}`;
  const createdAt = nowIso();

  if (existingRow) {
    db.prepare(`UPDATE exam_registrations SET full_name = ?, email = ?, branch = ?, section = ?, session_token = ? WHERE id = ?`)
      .run(payload.fullName, payload.email, payload.branch, payload.section, token, String(existingRow.id));
  } else {
    db.prepare(`INSERT INTO exam_registrations (id, test_id, full_name, roll_number, email, branch, section, status, session_token, created_at, violation_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(
        `examreg-${randomUUID()}`,
        payload.testId,
        payload.fullName,
        payload.rollNumber,
        payload.email,
        payload.branch,
        payload.section,
        "active",
        token,
        createdAt,
        0
      );
  }

  const registrationRow = db.prepare("SELECT * FROM exam_registrations WHERE test_id = ? AND roll_number = ?")
    .get(payload.testId, payload.rollNumber) as Record<string, unknown>;

  const sessionRow = db.prepare("SELECT * FROM exam_sessions WHERE token = ?").get(token) as Record<string, unknown> | undefined;
  if (!sessionRow) {
    db.prepare(`INSERT OR REPLACE INTO exam_sessions (token, registration_id, test_id, roll_number, answers_json, created_at, last_saved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(token, String(registrationRow.id), payload.testId, payload.rollNumber, toJson({}), createdAt, createdAt);
  }

  return { registration: mapExamRegistration(registrationRow), sessionToken: token };
}

export async function getExamSessionByToken(token?: string | null) {
  if (!token) {
    return null;
  }
  const db = getDatabase();
  const registrationRow = db.prepare("SELECT * FROM exam_registrations WHERE session_token = ?").get(token) as Record<string, unknown> | undefined;
  if (!registrationRow) {
    return null;
  }
  const registration = mapExamRegistration(registrationRow);
  if (registration.status === "completed") {
    return { status: "completed" as const, registration };
  }
  const sessionRow = db.prepare("SELECT * FROM exam_sessions WHERE token = ?").get(token) as Record<string, unknown> | undefined;
  const session = sessionRow ? mapExamSession(sessionRow) : {
    token,
    registrationId: registration.id,
    testId: registration.testId,
    rollNumber: registration.rollNumber,
    answers: {},
    createdAt: registration.createdAt,
    lastSavedAt: registration.createdAt
  };
  const database = await readDb();
  const test = database.tests.find((item) => item.id === registration.testId);
  if (!test) {
    throw new Error("Test not found.");
  }
  return { status: "active" as const, registration, session, test };
}

export async function autosaveExamSession(token: string, answers: Record<string, AttemptAnswer>) {
  const db = getDatabase();
  const now = nowIso();
  const registrationRow = db.prepare("SELECT * FROM exam_registrations WHERE session_token = ?").get(token) as Record<string, unknown> | undefined;
  if (!registrationRow) {
    throw new Error("Session not found.");
  }
  if (!registrationRow.started_at) {
    db.prepare("UPDATE exam_registrations SET started_at = ? WHERE id = ?").run(now, String(registrationRow.id));
  }
  db.prepare("UPDATE exam_sessions SET answers_json = ?, last_saved_at = ? WHERE token = ?").run(toJson(answers), now, token);
  const sessionRow = db.prepare("SELECT * FROM exam_sessions WHERE token = ?").get(token) as Record<string, unknown>;
  return mapExamSession(sessionRow);
}

export async function recordExamViolation(token: string, type: ExamViolation["type"]) {
  const db = getDatabase();
  const registrationRow = db.prepare("SELECT * FROM exam_registrations WHERE session_token = ?").get(token) as Record<string, unknown> | undefined;
  if (!registrationRow) {
    throw new Error("Session not found.");
  }
  const now = nowIso();
  db.prepare("INSERT INTO exam_violations (id, registration_id, test_id, roll_number, type, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .run(`violation-${randomUUID()}`, String(registrationRow.id), String(registrationRow.test_id), String(registrationRow.roll_number), type, now);
  const nextCount = Number(registrationRow.violation_count || 0) + 1;
  db.prepare("UPDATE exam_registrations SET violation_count = ? WHERE id = ?").run(nextCount, String(registrationRow.id));
  return { violationCount: nextCount };
}

export async function submitExamAttempt(token: string, submissionMode: "manual" | "auto", answers: Record<string, AttemptAnswer>) {
  const sessionData = await getExamSessionByToken(token);
  if (!sessionData || sessionData.status !== "active") {
    throw new Error("Session not found.");
  }
  const { registration, test } = sessionData;

  const startedAt = registration.startedAt || sessionData.session.createdAt;
  const attemptPayload: SubmitAttemptPayload = {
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
  const attempt = evaluateAttempt(test, attemptPayload);
  attempt.rollNumber = registration.rollNumber;
  attempt.studentEmail = registration.email;
  attempt.branch = registration.branch;
  attempt.section = registration.section;
  attempt.registrationId = registration.id;

  const db = getDatabase();
  insertAttempt(db, attempt);
  const completedAt = nowIso();
  db.prepare("UPDATE exam_registrations SET status = 'completed', completed_at = ? WHERE id = ?").run(completedAt, registration.id);
  db.prepare("DELETE FROM exam_sessions WHERE token = ?").run(token);
  return { attempt, registration: { ...registration, status: "completed", completedAt } };
}

export async function submitExamFeedback(token: string, payload: { difficultyRating: number; uiRating: number; calculatorRating: number; issues?: string; suggestions?: string }) {
  const db = getDatabase();
  const registrationRow = db.prepare("SELECT * FROM exam_registrations WHERE session_token = ?").get(token) as Record<string, unknown> | undefined;
  if (!registrationRow) {
    throw new Error("Session not found.");
  }
  const now = nowIso();
  db.prepare(`INSERT INTO exam_feedback (id, registration_id, test_id, roll_number, difficulty_rating, ui_rating, calculator_rating, issues, suggestions, submitted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(
      `feedback-${randomUUID()}`,
      String(registrationRow.id),
      String(registrationRow.test_id),
      String(registrationRow.roll_number),
      payload.difficultyRating,
      payload.uiRating,
      payload.calculatorRating,
      payload.issues || null,
      payload.suggestions || null,
      now
    );
  db.prepare("UPDATE exam_registrations SET session_token = NULL WHERE id = ?").run(String(registrationRow.id));
  return { submittedAt: now };
}

export async function trackLiveExamSession(userId: string, payload: TrackLiveExamSessionPayload) {
  const db = getDatabase();
  const user = getAllUsers(db).find((item) => item.id === userId);
  const test = getTestsSync(db).find((item) => item.id === payload.testId);
  if (!user || !test) {
    throw new Error("Unable to start live exam tracking.");
  }

  const sessionId = `${userId}:${test.id}`;
  db.prepare(`INSERT OR REPLACE INTO live_exam_sessions (id, user_id, student_name, email, year, test_id, test_title, subject, started_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(sessionId, user.id, user.name, user.email, user.year || "Passout", test.id, test.title, test.subject, payload.startedAt, nowIso());
}

export async function clearLiveExamSession(userId: string, testId: string) {
  getDatabase().prepare("DELETE FROM live_exam_sessions WHERE user_id = ? AND test_id = ?").run(userId, testId);
}

export async function createFeedback(payload: Omit<FeedbackEntry, "id" | "createdAt">) {
  const db = getDatabase();
  const feedback: FeedbackEntry = {
    id: `feedback-${randomUUID()}`,
    name: payload.name.trim(),
    email: payload.email.trim().toLowerCase(),
    role: payload.role,
    rating: Math.max(1, Math.min(5, Number(payload.rating || 5))),
    message: payload.message.trim(),
    createdAt: nowIso()
  };
  db.prepare("INSERT INTO feedback_entries (id, name, email, role, rating, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(feedback.id, feedback.name, feedback.email, feedback.role, feedback.rating, feedback.message, feedback.createdAt);
  return feedback;
}

export async function deleteFeedbackEntries(ids: string[]) {
  if (!ids.length) {
    return;
  }
  const db = getDatabase();
  const placeholders = ids.map(() => "?").join(", ");
  db.prepare(`DELETE FROM feedback_entries WHERE id IN (${placeholders})`).run(...ids);
}

export async function getAccessibleTestsForUser(userId: string, filters: TestFilters = {}) {
  const database = await readDb();
  const user = database.users.find((item) => item.id === userId);
  const accessibleSeriesIds = new Set(database.enrollments.filter((item) => item.userId === userId && new Date(item.validUntil).getTime() > Date.now()).map((item) => item.seriesId));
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
  const user = database.users.find((item) => item.id === userId);
  if (!user) {
    throw new Error("User not found.");
  }
  const ledger = database.referralLedger.filter((item) => item.referrerUserId === userId).map((item) => ({
    ...item,
    referredUser: database.users.find((userItem) => userItem.id === item.referredUserId)?.name ?? "Student"
  }));
  return { referralCode: user.referralCode, walletBalance: user.walletBalance, ledger };
}

export async function createContributorListing(payload: CreateContributorListingPayload, contributorUserId: string) {
  const db = getDatabase();
  const contributor = getAllUsers(db).find((user) => user.id === contributorUserId && user.role === "contributor");
  if (!contributor) {
    throw new Error("Contributor account not found.");
  }
  const series = normalizeSeries({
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
  });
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
  insertSeries(db, { ...series, listingId: listing.id });
  db.prepare("INSERT INTO contributor_listings (id, contributor_user_id, series_id, headline, description, revenue_share_percent, status, admin_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(listing.id, listing.contributorUserId, listing.seriesId, listing.headline, listing.description, listing.revenueSharePercent, listing.status, null, listing.createdAt);
  return { listing, series };
}

export async function reviewContributorListing(listingId: string, status: ContributorListing["status"], adminNote?: string) {
  const db = getDatabase();
  const row = db.prepare("SELECT * FROM contributor_listings WHERE id = ?").get(listingId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error("Contributor listing not found.");
  }
  db.prepare("UPDATE contributor_listings SET status = ?, admin_note = ? WHERE id = ?").run(status, adminNote || null, listingId);
  const listing = (await readDb()).contributorListings.find((item) => item.id === listingId);
  const series = listing ? getSeriesSync(db).find((item) => item.id === listing.seriesId) : undefined;
  if (listing && series) {
    insertSeries(db, { ...series, isPublished: status === "approved", marketplace: true, contributorUserId: listing.contributorUserId, listingId: listing.id });
  }
  return { listing, series };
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
  const headers = Object.keys(rows[0] ?? {
    attemptId: "", studentName: "", rollNumber: "", email: "", branch: "", section: "", year: "", subject: "", seriesTitle: "", testTitle: "", score: "", totalMarks: "", correctCount: "", wrongCount: "", skippedCount: "", answeredCount: "", timeSpentSeconds: "", startedAt: "", completedAt: "", submissionMode: ""
  });
  const csv = [headers.join(","), ...rows.map((row) => headers.map((header) => `"${String((row as Record<string, unknown>)[header] ?? "").replace(/"/g, '""')}"`).join(","))].join("\n");
  return csv;
}
