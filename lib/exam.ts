import { randomUUID } from "node:crypto";
import { AttemptAnswer, AttemptRecord, Question, QuestionBreakdown, SubmitAttemptPayload, Test } from "@/lib/types";

export function totalMarks(test: Test): number {
  return round(test.questions.reduce((sum, question) => sum + question.marks, 0));
}

export function isAnswered(value: AttemptAnswer | undefined): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return value !== undefined && String(value).trim() !== "";
}

export function isCorrect(question: Question, response: AttemptAnswer | undefined): boolean {
  if (!isAnswered(response)) {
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

export function evaluateAttempt(test: Test, payload: SubmitAttemptPayload): AttemptRecord {
  let score = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let skippedCount = 0;
  let answeredCount = 0;
  const topicStats: Record<string, { wrong: number; total: number }> = {};

  const questionBreakdown: QuestionBreakdown[] = test.questions.map((question, index) => {
    const response = payload.answers[question.id];
    let status: QuestionBreakdown["status"] = "skipped";
    let marksAwarded = 0;

    if (!isAnswered(response)) {
      skippedCount += 1;
    } else if (isCorrect(question, response)) {
      status = "correct";
      marksAwarded = question.marks;
      correctCount += 1;
      answeredCount += 1;
      score += marksAwarded;
    } else {
      status = "wrong";
      marksAwarded = question.negativeMarks ? -question.negativeMarks : 0;
      wrongCount += 1;
      answeredCount += 1;
      score += marksAwarded;
    }

    const stat = topicStats[question.topic] ?? { wrong: 0, total: 0 };
    stat.total += 1;
    if (status === "wrong") {
      stat.wrong += 1;
    }
    topicStats[question.topic] = stat;

    return {
      questionId: question.id,
      questionNumber: index + 1,
      prompt: question.prompt,
      topic: question.topic,
      type: question.type,
      correctAnswer: question.answer,
      response,
      status,
      marksAwarded: round(marksAwarded)
    };
  });

  const aiAnalysis = buildAiAnalysis(topicStats, questionBreakdown);
  const completedAt = new Date().toISOString();
  const timeSpentSeconds = Math.max(0, Math.round((new Date(completedAt).getTime() - new Date(payload.startedAt).getTime()) / 1000));

  return {
    attemptId: randomUUID(),
    testId: test.id,
    testTitle: test.title,
    studentName: payload.studentName,
    userId: payload.userId,
    year: payload.year,
    subject: test.subject,
    score: round(score),
    totalMarks: totalMarks(test),
    correctCount,
    wrongCount,
    skippedCount,
    answeredCount,
    timeSpentSeconds,
    startedAt: payload.startedAt,
    completedAt,
    submissionMode: payload.submissionMode,
    aiAnalysis,
    questionBreakdown
  };
}

function buildAiAnalysis(
  topicStats: Record<string, { wrong: number; total: number }>,
  questionBreakdown: QuestionBreakdown[]
) {
  const ranked = Object.entries(topicStats)
    .map(([topic, values]) => ({ topic, ...values }))
    .sort((left, right) => right.wrong - left.wrong);

  if (!ranked.some((entry) => entry.wrong > 0)) {
    return [
      {
        topic: "Strong Attempt",
        summary: "No incorrect answers were detected. Focus on maintaining speed and accuracy on repeat attempts.",
        recommendation: "Use harder mixed-topic papers to preserve momentum and speed under time pressure."
      }
    ];
  }

  return ranked.filter((entry) => entry.wrong > 0).map((entry) => {
    const wrongQuestions = questionBreakdown
      .filter((question) => question.topic === entry.topic && question.status === "wrong")
      .map((question) => `Q${question.questionNumber}`)
      .join(", ");

    return {
      topic: entry.topic,
      summary: `${entry.topic} has ${entry.wrong} incorrect response(s). ${wrongQuestions} were answered incorrectly.`,
      recommendation: `Revise ${entry.topic}, practice previous GATE questions, and retake a focused topic quiz before the next full mock.`
    };
  });
}

function round(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
