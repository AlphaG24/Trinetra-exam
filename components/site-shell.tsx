import Link from "next/link";

type AdminLinkMode = "hidden" | "auto" | "visible";

function isTruthyEnv(value: string | undefined) {
  if (!value) return false;
  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

export function SiteShell({
  children,
  title,
  eyebrow,
  description,
  adminLinkMode = "auto"
}: {
  children: React.ReactNode;
  title: string;
  eyebrow: string;
  description: string;
  adminLinkMode?: AdminLinkMode;
}) {
  const showAdminLink = adminLinkMode === "visible" || (adminLinkMode === "auto" && isTruthyEnv(process.env.TRINETRA_SHOW_ADMIN_LINK));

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
          <Link href="/feedback" className="ghost-button nav-button">
            Feedback
          </Link>
          <Link href="/student" className="ghost-button nav-button">
            Student Portal
          </Link>
          {showAdminLink ? (
            <Link href="/admin" className="secondary-button nav-button">
              Admin Login
            </Link>
          ) : null}
        </nav>
      </header>
      {children}
    </div>
  );
}
