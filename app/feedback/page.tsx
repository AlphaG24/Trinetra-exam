import { FeedbackForm } from "@/components/feedback-form";
import { SiteShell } from "@/components/site-shell";

export default function FeedbackPage() {
  return (
    <SiteShell
      eyebrow="Feedback Desk"
      title="Help Improve Trinetra"
      description="Share what feels strong, what feels confusing, and what should change before the next rollout."
      adminLinkMode="hidden"
    >
      <section className="section-grid motion-rise motion-delay-1">
        <article className="panel panel-highlight">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Student Experience</p>
              <h2>Small details matter in an exam platform.</h2>
              <p>
                Tell us if login felt confusing, if a test was hard to discover, if the exam screen felt strong, or if the
                result review can be clearer.
              </p>
            </div>
          </div>
          <div className="impact-grid">
            <div className="impact-card">
              <strong>UI / UX feedback</strong>
              <p>Point out friction in registration, navigation, timer visibility, or result review.</p>
            </div>
            <div className="impact-card">
              <strong>Question quality feedback</strong>
              <p>Report unclear questions, answer-key mismatch, or topic-classification issues.</p>
            </div>
            <div className="impact-card">
              <strong>Trust and usability feedback</strong>
              <p>Share what made the platform feel polished, reliable, or confusing.</p>
            </div>
          </div>
        </article>
        <article className="panel feedback-card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Send Feedback</p>
              <h3>Your message is saved for platform improvement</h3>
            </div>
          </div>
          <FeedbackForm />
        </article>
      </section>
    </SiteShell>
  );
}
