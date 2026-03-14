import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { getSubjects, getTests } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [subjects, tests] = await Promise.all([getSubjects(), getTests()]);
  const totalQuestions = tests.reduce((sum, test) => sum + test.questions.length, 0);

  return (
    <SiteShell
      eyebrow="Trinetra Full-Stack Exam Platform"
      title="Trinetra Exam Engine"
      description="Admin upload, student exams, server-side persistence, and GATE-style analytics in one stack."
    >
      <section className="hero-grid motion-rise motion-delay-1">
        <article className="hero-card hero-card-primary hero-card-featured">
          <div className="hero-signal">Exam Delivery | Evaluation | Analytics</div>
          <p className="eyebrow">Built For Real Test Series</p>
          <h2>Upload papers once, run polished exams, and review results with topic-level analysis.</h2>
          <p className="lead">
            Trinetra now supports admin-controlled ingestion, subject-wise discovery, repeated student attempts, timed GATE-style exams,
            answer analysis, Google sign-in, Render-ready database switching, and structured review of uploaded assets.
          </p>
          <div className="hero-actions">
            <Link href="/student" className="primary-button">
              Start As Student
            </Link>
            <Link href="/admin" className="ghost-button nav-button">
              Manage Tests
            </Link>
          </div>
          <div className="hero-footnote">
            Bulk import, MCQ/MSQ/NAT support, scientific calculator, auto-submit, review workflow.
          </div>
        </article>
        <article className="hero-card stat-card motion-rise motion-delay-2">
          <strong className="stat-value">{subjects.length}</strong>
          <span className="stat-label">Subjects supported</span>
          <p className="muted">Students can filter and search tests by subject instantly.</p>
        </article>
        <article className="hero-card stat-card motion-rise motion-delay-3">
          <strong className="stat-value">{tests.length}</strong>
          <span className="stat-label">Tests ready</span>
          <p className="muted">Admin-created and parsed tests are available from one student portal.</p>
        </article>
        <article className="hero-card stat-card motion-rise motion-delay-4">
          <strong className="stat-value">{totalQuestions}</strong>
          <span className="stat-label">Questions stored</span>
          <p className="muted">No artificial three-question cap. Each test can carry as many questions as needed.</p>
        </article>
      </section>

      <section className="section-grid motion-rise motion-delay-2">
        <article className="panel panel-highlight">
          <div className="panel-heading">
            <h3>What Trinetra Handles</h3>
          </div>
          <div className="feature-grid feature-grid-wide">
            <div className="feature-card feature-card-spotlight">
              <h4>Bulk Admin Operations</h4>
              <p>Upload folders containing multiple test bundles. The system splits them, infers titles, and tries to detect the correct subject.</p>
            </div>
            <div className="feature-card">
              <h4>Exam-Ready Experience</h4>
              <p>Timer, question palette, save and next, mark for review, auto submission, manual submission, and a scientific calculator.</p>
            </div>
            <div className="feature-card">
              <h4>Structured Review</h4>
              <p>Admins can compare source PDFs or PNGs beside the parsed questions and correct them before students see the paper.</p>
            </div>
            <div className="feature-card">
              <h4>AI-Style Result Analysis</h4>
              <p>Incorrect responses are mapped back to topics so weak areas like lexical analysis or routing become visible immediately.</p>
            </div>
            <div className="feature-card">
              <h4>Real Access Control</h4>
              <p>Students, contributors, and admins now use separate real accounts with year-wise visibility and server-backed persistence.</p>
            </div>
            <div className="feature-card">
              <h4>Publish Path</h4>
              <p>The app can use PostgreSQL through `DATABASE_URL` for Render deployments, while local work can still stay simple.</p>
            </div>
          </div>
        </article>
        <article className="panel panel-subjects">
          <div className="panel-heading">
            <h3>Available Subjects</h3>
          </div>
          <div className="chip-list">
            {subjects.map((subject) => (
              <span className="chip" key={subject}>
                {subject}
              </span>
            ))}
          </div>
        </article>
      </section>
    </SiteShell>
  );
}
