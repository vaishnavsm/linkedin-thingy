import Link from "next/link";
import { isGoogleAuthEnabled } from "@/lib/env";
import { getServerSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getServerSession();
  const viewerLabel = session?.user.name ?? session?.user.email ?? "Anonymous";
  const googleEnabled = isGoogleAuthEnabled();

  return (
    <main className="site-shell page-stack">
      <div className="top-nav">
        <div className="brand-mark">LinkedIn Label</div>
        <div className="inline-actions">
          <Link className="button-secondary" href="/sign-in">
            Sign in
          </Link>
          <Link className="button-primary" href="/dashboard">
            Dashboard
          </Link>
        </div>
      </div>

      <section className="hero">
        <div className="card inset hero-copy">
          <p className="eyebrow">Control panel</p>
          <h1 className="hero-title">Auth and badge mappings.</h1>
          <div className="actions">
            <Link className="button-primary" href={session ? "/dashboard" : "/sign-up"}>
              {session ? "Dashboard" : "Create account"}
            </Link>
            <Link className="button-secondary" href="/sign-in">
              Sign in
            </Link>
          </div>
        </div>

        <aside className="card card-body">
          <p className="eyebrow">Session</p>
          <h2 className="card-title">{session ? viewerLabel : "Not signed in"}</h2>
          <div className="inline-meta">
            <span className="pill">{googleEnabled ? "Google enabled" : "Google optional"}</span>
            <span className="pill neutral">Cookie session API</span>
          </div>
        </aside>
      </section>

      <section className="section-grid">
        <article className="card card-body">
          <p className="eyebrow">Auth</p>
          <h3 className="card-title">`/api/auth/*`</h3>
        </article>

        <article className="card card-body">
          <p className="eyebrow">Data</p>
          <h3 className="card-title">`/api/badges`</h3>
        </article>

        <article className="card card-body">
          <p className="eyebrow">Origins</p>
          <h3 className="card-title">Trusted extensions</h3>
        </article>
      </section>
    </main>
  );
}
