"use client";

import { useState } from "react";

type FeedbackFormProps = {
  compact?: boolean;
};

type FeedbackRole = "student" | "parent" | "teacher" | "other";

export function FeedbackForm({ compact = false }: FeedbackFormProps) {
  const [form, setForm] = useState({
    name: "",
    email: "",
    role: "student" as FeedbackRole,
    rating: 5,
    message: ""
  });
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setAlert(null);

    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form)
    });

    const payload = (await response.json()) as { message?: string; error?: string };
    if (!response.ok) {
      setAlert({ tone: "error", message: payload.error ?? "Unable to submit feedback." });
      setBusy(false);
      return;
    }

    setForm({
      name: "",
      email: "",
      role: "student",
      rating: 5,
      message: ""
    });
    setAlert({ tone: "success", message: payload.message ?? "Feedback submitted successfully." });
    setBusy(false);
  }

  return (
    <form className={`stack-form ${compact ? "compact-stack" : ""}`} onSubmit={handleSubmit}>
      <div className={compact ? "two-column" : "feedback-grid"}>
        <label>
          Name
          <input
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            placeholder="Your name"
            required
          />
        </label>
        <label>
          Email
          <input
            value={form.email}
            onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
            type="email"
            placeholder="you@example.com"
            required
          />
        </label>
      </div>
      <div className={compact ? "two-column" : "feedback-grid feedback-grid-tight"}>
        <label>
          I am a
          <select
            value={form.role}
            onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as FeedbackRole }))}
          >
            <option value="student">Student</option>
            <option value="teacher">Teacher</option>
            <option value="parent">Parent</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label>
          Experience rating
          <select
            value={form.rating}
            onChange={(event) => setForm((current) => ({ ...current, rating: Number(event.target.value) }))}
          >
            {[5, 4, 3, 2, 1].map((rating) => (
              <option key={rating} value={rating}>
                {rating} / 5
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        Feedback
        <textarea
          value={form.message}
          onChange={(event) => setForm((current) => ({ ...current, message: event.target.value }))}
          rows={compact ? 4 : 5}
          placeholder="Tell us what felt strong, what felt confusing, and what should improve next."
          required
        />
      </label>
      {alert ? <div className={`alert-banner ${alert.tone === "error" ? "alert-error" : "alert-success"}`}>{alert.message}</div> : null}
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? "Sending feedback..." : "Send Feedback"}
      </button>
    </form>
  );
}
