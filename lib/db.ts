import * as postgresDb from "@/lib/db-postgres";
import * as sqliteDb from "@/lib/db-sqlite";

type DbModule = typeof import("@/lib/db-sqlite");

function getImpl(): DbModule {
  return process.env.DATABASE_URL ? (postgresDb as DbModule) : sqliteDb;
}

export type PurchaseCalculation = import("@/lib/db-sqlite").PurchaseCalculation;

export const readDb: DbModule["readDb"] = (...args) => getImpl().readDb(...args);
export const writeDb: DbModule["writeDb"] = (...args) => getImpl().writeDb(...args);
export const getTests: DbModule["getTests"] = (...args) => getImpl().getTests(...args);
export const getTestById: DbModule["getTestById"] = (...args) => getImpl().getTestById(...args);
export const getSubjects: DbModule["getSubjects"] = (...args) => getImpl().getSubjects(...args);
export const authenticateAdmin: DbModule["authenticateAdmin"] = (...args) => getImpl().authenticateAdmin(...args);
export const registerUser: DbModule["registerUser"] = (...args) => getImpl().registerUser(...args);
export const authenticateUser: DbModule["authenticateUser"] = (...args) => getImpl().authenticateUser(...args);
export const authenticateOrCreateGoogleUser: DbModule["authenticateOrCreateGoogleUser"] = (...args) => getImpl().authenticateOrCreateGoogleUser(...args);
export const createSession: DbModule["createSession"] = (...args) => getImpl().createSession(...args);
export const getSessionUser: DbModule["getSessionUser"] = (...args) => getImpl().getSessionUser(...args);
export const destroySession: DbModule["destroySession"] = (...args) => getImpl().destroySession(...args);
export const createTest: DbModule["createTest"] = (...args) => getImpl().createTest(...args);
export const createManyTests: DbModule["createManyTests"] = (...args) => getImpl().createManyTests(...args);
export const updateTest: DbModule["updateTest"] = (...args) => getImpl().updateTest(...args);
export const deleteTest: DbModule["deleteTest"] = (...args) => getImpl().deleteTest(...args);
export const deleteSeries: DbModule["deleteSeries"] = (...args) => getImpl().deleteSeries(...args);
export const getCatalogSeriesViews: DbModule["getCatalogSeriesViews"] = (...args) => getImpl().getCatalogSeriesViews(...args);
export const createSeries: DbModule["createSeries"] = (...args) => getImpl().createSeries(...args);
export const createCoupon: DbModule["createCoupon"] = (...args) => getImpl().createCoupon(...args);
export const calculatePurchase: DbModule["calculatePurchase"] = (...args) => getImpl().calculatePurchase(...args);
export const createPurchase: DbModule["createPurchase"] = (...args) => getImpl().createPurchase(...args);
export const getStudentAttempts: DbModule["getStudentAttempts"] = (...args) => getImpl().getStudentAttempts(...args);
export const submitAttempt: DbModule["submitAttempt"] = (...args) => getImpl().submitAttempt(...args);
export const trackLiveExamSession: DbModule["trackLiveExamSession"] = (...args) => getImpl().trackLiveExamSession(...args);
export const clearLiveExamSession: DbModule["clearLiveExamSession"] = (...args) => getImpl().clearLiveExamSession(...args);
export const createFeedback: DbModule["createFeedback"] = (...args) => getImpl().createFeedback(...args);
export const deleteFeedbackEntries: DbModule["deleteFeedbackEntries"] = (...args) => getImpl().deleteFeedbackEntries(...args);
export const getAccessibleTestsForUser: DbModule["getAccessibleTestsForUser"] = (...args) => getImpl().getAccessibleTestsForUser(...args);
export const getReferralSummary: DbModule["getReferralSummary"] = (...args) => getImpl().getReferralSummary(...args);
export const createContributorListing: DbModule["createContributorListing"] = (...args) => getImpl().createContributorListing(...args);
export const reviewContributorListing: DbModule["reviewContributorListing"] = (...args) => getImpl().reviewContributorListing(...args);
export const getAdminCommerceOverview: DbModule["getAdminCommerceOverview"] = (...args) => getImpl().getAdminCommerceOverview(...args);
export const exportAttemptsCsv: DbModule["exportAttemptsCsv"] = (...args) => getImpl().exportAttemptsCsv(...args);
export const registerExamCandidate: DbModule["registerExamCandidate"] = (...args) => getImpl().registerExamCandidate(...args);
export const getExamSessionByToken: DbModule["getExamSessionByToken"] = (...args) => getImpl().getExamSessionByToken(...args);
export const autosaveExamSession: DbModule["autosaveExamSession"] = (...args) => getImpl().autosaveExamSession(...args);
export const recordExamViolation: DbModule["recordExamViolation"] = (...args) => getImpl().recordExamViolation(...args);
export const submitExamAttempt: DbModule["submitExamAttempt"] = (...args) => getImpl().submitExamAttempt(...args);
export const submitExamFeedback: DbModule["submitExamFeedback"] = (...args) => getImpl().submitExamFeedback(...args);
