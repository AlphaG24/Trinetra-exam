import Link from "next/link";
import { FeedbackForm } from "@/components/feedback-form";
import { SiteShell } from "@/components/site-shell";
import { getSubjects, getTests } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [subjects, tests] = await Promise.all([getSubjects(), getTests()]);
  const totalQuestions = tests.reduce((sum, test) => sum + test.questions.length, 0);

  return (
    <SiteShell
      eyebrow="Trinetra Exam Platform"
      title="Trinetra Exam Engine"
      description="A polished GATE-style exam platform with timed tests, analytics, and year-wise access."
    >
      <section className="hero-grid motion-rise motion-delay-1">
        <article className="hero-card hero-card-primary hero-card-featured">
          <div className="hero-signal">Exam Delivery | Evaluation | Analytics</div>
          <p className="eyebrow">Built For Real Test Series</p>
          <h2>
            Run <span className="hero-emphasis">serious mock tests</span>, measure progress, and improve with
            <span className="hero-emphasis"> topic-level analysis</span>.
          </h2>
          <p className="lead">
            Trinetra brings together year-wise access, subject-wise discovery, repeated attempts, timed GATE-style exams,
            scientific calculator support, and detailed result analysis in one focused student experience.
          </p>
          <div className="hero-actions">
            <Link href="/login?next=%2Fstudent" className="primary-button">
              Sign In To Start
            </Link>
            <Link href="/login?next=%2Fstudent" className="ghost-button nav-button">
              Explore Tests
            </Link>
            <Link href="/features" className="ghost-button nav-button">
              See Features
            </Link>
          </div>
          <div className="hero-footnote">
            <strong>MCQ, MSQ, and NAT</strong> support with <strong>scientific calculator</strong>, auto-submit, and instant analysis.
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
          <p className="muted">All available tests are searchable from one student portal.</p>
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
              <h4>Year-Wise Practice</h4>
              <p>Tests can be matched to 1st year, 2nd year, 3rd year, 4th year, or passout students for a more relevant experience.</p>
            </div>
            <div className="feature-card">
              <h4>Exam-Ready Experience</h4>
              <p>Timer, question palette, save and next, mark for review, auto submission, manual submission, and a scientific calculator.</p>
            </div>
            <div className="feature-card">
              <h4>Flexible Test Formats</h4>
              <p>Practice MCQ, MSQ, and NAT questions with a layout designed to feel close to a real GATE-style exam.</p>
            </div>
            <div className="feature-card">
              <h4>AI-Style Result Analysis</h4>
              <p>Incorrect responses are mapped back to topics so weak areas like lexical analysis or routing become visible immediately.</p>
            </div>
            <div className="feature-card">
              <h4>Personal Progress Tracking</h4>
              <p>Your attempts, scores, answered count, and time spent stay connected to your account for later review.</p>
            </div>
            <div className="feature-card">
              <h4>Repeat Attempts</h4>
              <p>Re-attempt tests any number of times and compare how your score and topic performance change over time.</p>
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

      <section className="section-grid motion-rise motion-delay-3">
        <article className="panel page-intro">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Platform Structure</p>
              <h3>Why this is now a cleaner multi-page experience</h3>
            </div>
          </div>
          <div className="impact-grid">
            <div className="impact-card">
              <strong>Overview Page</strong>
              <p>Students get a strong first impression, platform summary, and quick entry points without seeing portal clutter.</p>
            </div>
            <div className="impact-card">
              <strong>Features Page</strong>
              <p>All major exam, scoring, and analytics capabilities are explained clearly before signup.</p>
            </div>
            <div className="impact-card">
              <strong>Feedback Page</strong>
              <p>Students can share what feels confusing or impressive without entering the portal first.</p>
            </div>
          </div>
          <div className="hero-actions">
            <Link href="/features" className="primary-button">
              Open Features
            </Link>
            <Link href="/feedback" className="ghost-button nav-button">
              Open Feedback
            </Link>
          </div>
        </article>
        <article className="panel feedback-card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Quick Feedback</p>
              <h3>Tell us what students should feel better</h3>
              <p>
                Share UI issues, login friction, paper quality, or anything that should feel more polished before a wider launch.
              </p>
            </div>
          </div>
          <FeedbackForm compact />
        </article>
      </section>
    </SiteShell>
  );
}
