import Link from "next/link";
import { SiteShell } from "@/components/site-shell";
import { getSubjects, getTests } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function FeaturesPage() {
  const [subjects, tests] = await Promise.all([getSubjects(), getTests()]);

  return (
    <SiteShell
      eyebrow="Platform Features"
      title="Why Trinetra Feels Exam-Ready"
      description="A cleaner, multi-page product flow for discovery, preparation, test-taking, and review."
    >
      <section className="section-grid motion-rise motion-delay-1">
        <article className="panel panel-highlight">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Core Strength</p>
              <h2>Built to feel serious from the first click to the final result.</h2>
            </div>
          </div>
          <div className="feature-grid feature-grid-wide">
            <div className="feature-card feature-card-spotlight">
              <h4>Real GATE-Style Exam Flow</h4>
              <p>Timer, palette, save and next, mark for review, scientific calculator, auto-submit, and manual submit policies.</p>
            </div>
            <div className="feature-card">
              <h4>Flexible Question Types</h4>
              <p>MCQ, MSQ, and NAT are supported in one exam engine with GATE-style scoring rules.</p>
            </div>
            <div className="feature-card">
              <h4>Year-Wise Access</h4>
              <p>Students only see tests mapped to their academic year or to all-year visibility.</p>
            </div>
            <div className="feature-card">
              <h4>Focused Paper Interface</h4>
              <p>Questions are shown in a calm, exam-style layout so students can stay locked in on solving, not navigation.</p>
            </div>
            <div className="feature-card">
              <h4>Progress Memory</h4>
              <p>Scores, time spent, answered count, and topic breakdowns are preserved per account.</p>
            </div>
            <div className="feature-card">
              <h4>Clear Result Review</h4>
              <p>After submission, students can quickly see score, answered count, time spent, and topic-level weak areas.</p>
            </div>
          </div>
        </article>
        <article className="panel">
          <div className="panel-heading">
            <h3>At A Glance</h3>
          </div>
          <div className="impact-grid">
            <div className="impact-card">
              <strong>{subjects.length} subjects</strong>
              <p>Includes full syllabus GATE mock test, mathematics, aptitude, and core CSE areas.</p>
            </div>
            <div className="impact-card">
              <strong>{tests.length} hosted tests</strong>
              <p>No hard question cap. Each paper can carry the number of questions you actually need.</p>
            </div>
            <div className="impact-card">
              <strong>Built for repeat practice</strong>
              <p>Students can attempt again, compare performance, and build confidence across multiple mocks.</p>
            </div>
          </div>
          <div className="hero-actions">
            <Link href="/login?next=%2Fstudent" className="primary-button">
              Sign In To Portal
            </Link>
            <Link href="/feedback" className="ghost-button nav-button">
              Share Feedback
            </Link>
          </div>
        </article>
      </section>
    </SiteShell>
  );
}
