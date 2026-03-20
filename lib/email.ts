type ResultEmailPayload = {
  to: string;
  studentName: string;
  testTitle: string;
  score: number;
  totalMarks: number;
  correctCount: number;
  wrongCount: number;
  skippedCount: number;
  timeSpentSeconds: number;
  completedAt: string;
  percentage?: number;
  rank?: number | null;
  percentile?: number | null;
  breakdown?: Array<{
    number: number;
    prompt: string;
    correctAnswer: string;
    response: string;
    status: "Correct" | "Wrong" | "Unattempted";
    marks: number;
  }>;
  averageTime?: number;
};

type RegistrationEmailPayload = {
  to: string;
  studentName: string;
  examTitle: string;
  rollNumber: string;
};

export async function sendRegistrationEmail(payload: RegistrationEmailPayload) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) {
    return { skipped: true };
  }

  const subject = `Registration Confirmed: ${payload.examTitle}`;
  const html = `
    <div style="font-family:Arial,sans-serif;color:#1b2430;">
      <h2>Hi ${payload.studentName},</h2>
      <p>Your registration for <strong>${payload.examTitle}</strong> has been confirmed.</p>
      <p><strong>Roll Number:</strong> ${payload.rollNumber}</p>
      <p>Please be ready for the exam. All instructions will appear on the exam screen.</p>
      <p>Thank you for registering.</p>
    </div>
  `;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject,
      html
    })
  });

  return { ok: response.ok };
}

export async function sendResultEmail(payload: ResultEmailPayload) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) {
    return { skipped: true };
  }

  const subject = `Congratulations ${payload.studentName}! Your ${payload.testTitle} Results`;
  const breakdownRows = payload.breakdown ?? [];
  const breakdownTable = breakdownRows.length
    ? `
      <table style="border-collapse:collapse;width:100%;margin-top:16px;">
        <thead>
          <tr>
            <th style="text-align:left;border:1px solid #e5e7eb;padding:6px;">Q#</th>
            <th style="text-align:left;border:1px solid #e5e7eb;padding:6px;">Status</th>
            <th style="text-align:left;border:1px solid #e5e7eb;padding:6px;">Your Answer</th>
            <th style="text-align:left;border:1px solid #e5e7eb;padding:6px;">Correct</th>
            <th style="text-align:left;border:1px solid #e5e7eb;padding:6px;">Marks</th>
          </tr>
        </thead>
        <tbody>
          ${breakdownRows.map((row) => `
            <tr>
              <td style="border:1px solid #e5e7eb;padding:6px;">${row.number}</td>
              <td style="border:1px solid #e5e7eb;padding:6px;">${row.status}</td>
              <td style="border:1px solid #e5e7eb;padding:6px;">${row.response}</td>
              <td style="border:1px solid #e5e7eb;padding:6px;">${row.correctAnswer}</td>
              <td style="border:1px solid #e5e7eb;padding:6px;">${row.marks}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    `
    : "";

  const html = `
    <div style="font-family:Arial,sans-serif;color:#1b2430;">
      <h2>Congratulations ${payload.studentName}!</h2>
      <p>Here are your official results for <strong>${payload.testTitle}</strong>. Thank you for completing the exam with Trinetraedu.ai.</p>
      <table style="border-collapse:collapse;margin:16px 0;">
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Total Score</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.score} / ${payload.totalMarks}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Percentage</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.percentage ?? "-"}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Rank</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.rank ?? "-"}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Percentile</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.percentile ?? "-"}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Correct</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.correctCount}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Wrong</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.wrongCount}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Unattempted</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.skippedCount}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Time Taken</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${formatDuration(payload.timeSpentSeconds)}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Avg. Time / Question</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${payload.averageTime ? `${payload.averageTime.toFixed(2)} sec` : "-"}</td></tr>
        <tr><td style="padding:6px 12px;border:1px solid #e5e7eb;">Submitted At</td><td style="padding:6px 12px;border:1px solid #e5e7eb;">${new Date(payload.completedAt).toLocaleString("en-IN")}</td></tr>
      </table>
      ${breakdownTable}
      <p style="margin-top:18px;">We appreciate your effort and wish you the very best.</p>
      <p>Thank you for choosing <strong>Trinetraedu.ai</strong>.</p>
    </div>
  `;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject,
      html
    })
  });

  return { ok: response.ok };
}

function formatDuration(totalSeconds: number) {
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}
