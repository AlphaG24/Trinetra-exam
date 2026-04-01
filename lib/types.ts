export type QuestionType = "MCQ" | "MSQ" | "NAT";
export type UserRole = "admin" | "student" | "contributor";
export type CouponType = "percent" | "fixed" | "waive";
export type PurchaseStatus = "paid" | "waived";
export type EnrollmentStatus = "active" | "expired";
export type ListingStatus = "draft" | "pending" | "approved" | "rejected";
export type AcademicYear = "1st Year" | "2nd Year" | "3rd Year" | "4th Year" | "Passout";
export type SubmissionPolicy = "manual" | "automatic" | "both";

export type AssetRole =
  | "question-paper"
  | "answer-key"
  | "hint-solution"
  | "question-folder"
  | "manual-entry"
  | "embedded-answer"
  | "unclassified";

export type ExtractionStatus = "pending" | "extracted" | "failed" | "skipped";
export type DetectionMethod = "filename" | "content" | "ocr" | "content+filename" | "manual";
export type ParseSource = "manual" | "parsed" | "template";

export type SourceType = "pdf_png" | "folder" | "manual";
export type AnswerSourceType = "separate" | "embedded" | "other_bundle";

export type UploadedAsset = {
  name: string;
  detectedRole: AssetRole;
  relativePath?: string;
  storedPath?: string;
  extractedTextPreview?: string;
  confidence?: number;
  detectionMethod?: DetectionMethod;
  extractionStatus?: ExtractionStatus;
  extractionError?: string;
};

export type Question = {
  id: string;
  type: QuestionType;
  prompt: string;
  topic: string;
  section?: string;
  marks: number;
  negativeMarks: number;
  options?: string[];
  answer: string | string[];
  imageUrl?: string;
};

export type ParseSummary = {
  source: ParseSource;
  parsedQuestionCount: number;
  answerCoverage: number;
  warnings: string[];
};

export type Test = {
  id: string;
  title: string;
  subject: string;
  durationMinutes: number;
  submissionPolicy: SubmissionPolicy;
  questionSourceType: SourceType;
  answerSourceType: AnswerSourceType;
  notes: string;
  createdAt: string;
  availabilityYears: AcademicYear[];
  gateSyllabusOnly: boolean;
  assetSummary: {
    questionFiles: UploadedAsset[];
    answerFiles: UploadedAsset[];
    folderFiles: UploadedAsset[];
  };
  questions: Question[];
  parseSummary?: ParseSummary;
};

export type ValidityPlan = {
  id: string;
  label: string;
  durationMonths: number;
  price: number;
};

export type TestSeries = {
  id: string;
  title: string;
  subject: string;
  description: string;
  testIds: string[];
  createdByUserId: string;
  contributorUserId?: string;
  listingId?: string;
  isPublished: boolean;
  allowCoupons: boolean;
  couponRequired: boolean;
  marketplace: boolean;
  pricePlans: ValidityPlan[];
  tags: string[];
  createdAt: string;
};

export type Coupon = {
  id: string;
  code: string;
  type: CouponType;
  value: number;
  applicableSeriesIds: string[];
  active: boolean;
  maxUses: number;
  usedCount: number;
  expiresAt?: string;
  createdByUserId: string;
  createdAt: string;
};

export type User = {
  id: string;
  email: string;
  password: string;
  name: string;
  role: UserRole;
  year?: AcademicYear;
  referralCode: string;
  referredByCode?: string;
  walletBalance: number;
  createdAt: string;
};

export type SessionRecord = {
  token: string;
  userId: string;
  role: UserRole;
  createdAt: string;
  expiresAt: string;
};

export type Enrollment = {
  id: string;
  userId: string;
  seriesId: string;
  planId: string;
  purchaseId: string;
  accessEmail: string;
  purchasedAt: string;
  validUntil: string;
  status: EnrollmentStatus;
};

export type Purchase = {
  id: string;
  userId: string;
  seriesId: string;
  planId: string;
  accessEmail: string;
  basePrice: number;
  discountAmount: number;
  walletAppliedAmount: number;
  finalPrice: number;
  couponCode?: string;
  referralBenefitAmount: number;
  contributorEarningAmount: number;
  contributorUserId?: string;
  paidAt: string;
  status: PurchaseStatus;
};

export type ReferralLedgerEntry = {
  id: string;
  referrerUserId: string;
  referredUserId: string;
  purchaseId: string;
  amount: number;
  createdAt: string;
};

export type ContributorListing = {
  id: string;
  contributorUserId: string;
  seriesId: string;
  headline: string;
  description: string;
  revenueSharePercent: number;
  status: ListingStatus;
  adminNote?: string;
  createdAt: string;
};

export type AttemptAnswer = string | string[];

export type QuestionBreakdown = {
  questionId: string;
  questionNumber: number;
  prompt: string;
  topic: string;
  type: QuestionType;
  correctAnswer: string | string[];
  response?: AttemptAnswer;
  status: "correct" | "wrong" | "skipped";
  marksAwarded: number;
};

export type AnalysisEntry = {
  topic: string;
  summary: string;
  recommendation: string;
};

export type AttemptRecord = {
  attemptId: string;
  testId: string;
  testTitle: string;
  studentName: string;
  rollNumber?: string;
  studentEmail?: string;
  branch?: string;
  section?: string;
  registrationId?: string;
  userId?: string;
  year: AcademicYear;
  subject: string;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  answeredCount: number;
  timeSpentSeconds: number;
  startedAt: string;
  completedAt: string;
  submissionMode: "manual" | "auto";
  aiAnalysis: AnalysisEntry[];
  questionBreakdown: QuestionBreakdown[];
};

export type ExamRegistration = {
  id: string;
  testId: string;
  fullName: string;
  rollNumber: string;
  email: string;
  branch: string;
  section: string;
  status: "active" | "completed";
  sessionToken?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  violationCount: number;
};

export type ExamSession = {
  token: string;
  registrationId: string;
  testId: string;
  rollNumber: string;
  answers: Record<string, AttemptAnswer>;
  createdAt: string;
  lastSavedAt: string;
};

export type ExamViolation = {
  id: string;
  registrationId: string;
  testId: string;
  rollNumber: string;
  type: "blur" | "visibility" | "fullscreen" | "copy" | "paste" | "contextmenu" | "other";
  createdAt: string;
};

export type ExamFeedback = {
  id: string;
  registrationId: string;
  testId: string;
  rollNumber: string;
  difficultyRating: number;
  uiRating: number;
  calculatorRating: number;
  issues?: string;
  suggestions?: string;
  submittedAt: string;
};

export type LiveExamSession = {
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
};

export type FeedbackEntry = {
  id: string;
  name: string;
  email: string;
  role: "student" | "parent" | "teacher" | "other";
  rating: number;
  message: string;
  createdAt: string;
};

export type Database = {
  subjects: string[];
  tests: Test[];
  attempts: AttemptRecord[];
  examRegistrations: ExamRegistration[];
  examSessions: ExamSession[];
  examViolations: ExamViolation[];
  examFeedback: ExamFeedback[];
  liveExamSessions: LiveExamSession[];
  feedbackEntries: FeedbackEntry[];
  users: User[];
  sessions: SessionRecord[];
  testSeries: TestSeries[];
  coupons: Coupon[];
  purchases: Purchase[];
  enrollments: Enrollment[];
  referralLedger: ReferralLedgerEntry[];
  contributorListings: ContributorListing[];
};

export type TestFilters = {
  subject?: string;
  search?: string;
};

export type StudentProfile = {
  id: string;
  name: string;
  email: string;
  year: AcademicYear;
  subject: string;
  role: Exclude<UserRole, "admin">;
  referralCode: string;
  walletBalance: number;
};

export type StudentAuthPayload = {
  email: string;
  password: string;
};

export type StudentRegisterPayload = {
  name: string;
  email: string;
  password: string;
  year: AcademicYear;
  role: Exclude<UserRole, "admin">;
  referredByCode?: string;
};

export type GoogleAuthPayload = {
  idToken: string;
  year?: AcademicYear;
  role?: Exclude<UserRole, "admin">;
  referredByCode?: string;
};

export type AdminLoginPayload = {
  email?: string;
  password?: string;
  pin?: string;
};

export type AdminTestPayload = {
  title: string;
  subject: string;
  durationMinutes: number;
  submissionPolicy: SubmissionPolicy;
  questionSourceType: SourceType;
  answerSourceType: AnswerSourceType;
  notes: string;
  availabilityYears: AcademicYear[];
  gateSyllabusOnly: boolean;
  assetSummary: Test["assetSummary"];
  questions: Question[];
  parseSummary?: ParseSummary;
};

export type AdminTestUpdatePayload = {
  testId: string;
  notes: string;
  questions: Question[];
};

export type SubmitAttemptPayload = {
  testId: string;
  studentName: string;
  rollNumber?: string;
  studentEmail?: string;
  branch?: string;
  section?: string;
  registrationId?: string;
  userId?: string;
  year: AcademicYear;
  startedAt: string;
  submissionMode: "manual" | "auto";
  answers: Record<string, AttemptAnswer>;
};

export type TrackLiveExamSessionPayload = {
  testId: string;
  startedAt: string;
};

export type CreateSeriesPayload = {
  title: string;
  subject: string;
  description: string;
  testIds: string[];
  allowCoupons: boolean;
  couponRequired: boolean;
  marketplace: boolean;
  pricePlans: ValidityPlan[];
  tags: string[];
};

export type CreateCouponPayload = {
  code: string;
  type: CouponType;
  value: number;
  applicableSeriesIds: string[];
  active: boolean;
  maxUses: number;
  expiresAt?: string;
};

export type CreatePurchasePayload = {
  seriesId: string;
  planId: string;
  couponCode?: string;
};

export type RazorpayOrderRequest = {
  seriesId: string;
  planId: string;
  couponCode?: string;
};

export type RazorpayOrderResponse = {
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  seriesTitle: string;
};

export type RazorpayPaymentVerificationRequest = {
  seriesId: string;
  planId: string;
  couponCode?: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
};

export type CreateContributorListingPayload = {
  title: string;
  subject: string;
  description: string;
  headline: string;
  revenueSharePercent: number;
  testIds: string[];
  pricePlans: ValidityPlan[];
  tags: string[];
};

export type CatalogSeriesView = TestSeries & {
  tests: Test[];
  hasAccess: boolean;
  activeEnrollment?: Enrollment;
  listing?: ContributorListing;
  contributor?: Pick<User, "id" | "name" | "email">;
};
