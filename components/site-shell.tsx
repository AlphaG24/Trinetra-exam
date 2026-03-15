import Link from "next/link";

export function SiteShell({
  children,
  title,
  eyebrow,
  description
}: {
  children: React.ReactNode;
  title: string;
  eyebrow: string;
  description: string;
}) {
  return (
    <div className="shell">
      <div className="shell-decor shell-decor-one" />
      <div className="shell-decor shell-decor-two" />
      <header className="topbar motion-rise">
        <div className="topbar-brand">
          <span className="brand-mark">TR</span>
          <div>
            <p className="eyebrow">{eyebrow}</p>
            <h1>{title}</h1>
            <p className="muted">{description}</p>
          </div>
        </div>
        <nav className="topbar-actions">
          <Link href="/" className="ghost-button nav-button">
            Overview
          </Link>
          <Link href="/features" className="ghost-button nav-button">
            Features
          </Link>
          <Link href="/feedback" className="ghost-button nav-button">
            Feedback
          </Link>
          <Link href="/student" className="ghost-button nav-button">
            Student Portal
          </Link>
          <Link href="/admin" className="secondary-button nav-button">
            Admin Login
          </Link>
        </nav>
      </header>
      {children}
    </div>
  );
}
