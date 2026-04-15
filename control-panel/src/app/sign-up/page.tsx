import Link from "next/link";
import { redirect } from "next/navigation";
import { SignUpForm } from "@/components/sign-up-form";
import { getServerSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  const session = await getServerSession();

  if (session) {
    redirect("/dashboard");
  }

  return (
    <main className="auth-shell">
      <div className="auth-wrap">
        <section className="card inset auth-card">
          <p className="eyebrow">Create account</p>
          <h1 className="hero-title" style={{ fontSize: "clamp(2.4rem, 8vw, 4rem)" }}>
            Create account.
          </h1>
          <div className="inline-actions">
            <span className="pill">Username</span>
            <span className="pill neutral">Email</span>
          </div>
        </section>

        <section className="card auth-card">
          <SignUpForm />
          <p className="muted">
            Already have an account?{" "}
            <Link href="/sign-in" style={{ color: "var(--accent-strong)" }}>
              Sign in instead
            </Link>
          </p>
        </section>
      </div>
    </main>
  );
}
