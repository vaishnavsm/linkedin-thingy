import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/sign-in-form";
import { isGoogleAuthEnabled } from "@/lib/env";
import { getServerSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const session = await getServerSession();

  if (session) {
    redirect("/dashboard");
  }

  return (
    <main className="auth-shell">
      <div className="auth-wrap">
        <section className="card inset auth-card">
          <p className="eyebrow">Sign in</p>
          <h1 className="hero-title" style={{ fontSize: "clamp(2.4rem, 8vw, 4rem)" }}>
            Sign in.
          </h1>
          <div className="inline-actions">
            <span className="pill neutral">Username</span>
            <span className="pill neutral">Password</span>
          </div>
        </section>

        <section className="card auth-card">
          <SignInForm googleEnabled={isGoogleAuthEnabled()} />
          <p className="muted">
            No account?{" "}
            <Link href="/sign-up" style={{ color: "var(--accent-strong)" }}>
              Create one
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
