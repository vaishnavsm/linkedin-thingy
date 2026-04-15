"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { SignOutButton } from "@/components/sign-out-button";

type LeadPayload = {
  viewer: string;
  transport: "cookie-or-bearer";
  fetchedAt: string;
  leads: Array<{
    id: string;
    company: string;
    label: string;
    priority: string;
    score: number;
    rationale: string;
  }>;
};

type DashboardShellProps = {
  viewerLabel: string;
  email: string;
};

async function fetchLeadPayload() {
  const response = await fetch("/api/mock-data", {
    cache: "no-store",
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    return {
      error: body?.error ?? "Unable to fetch protected data.",
      payload: null,
    };
  }

  return {
    error: null,
    payload: (await response.json()) as LeadPayload,
  };
}

export function DashboardShell({ viewerLabel, email }: DashboardShellProps) {
  const [payload, setPayload] = useState<LeadPayload | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const result = await fetchLeadPayload();

      if (cancelled) {
        return;
      }

      if (result.error) {
        setErrorMessage(result.error);
        return;
      }

      startTransition(() => {
        setErrorMessage(null);
        setPayload(result.payload);
      });
    })();

    return () => {
      cancelled = true;
    };
  }, [startTransition]);

  return (
    <main className="site-shell page-stack">
      <div className="top-nav">
        <div className="brand-mark">LinkedIn Label</div>
        <div className="inline-actions">
          <Link className="button-ghost" href="/">
            Home
          </Link>
          <SignOutButton />
        </div>
      </div>

      <section className="hero">
        <div className="card inset hero-copy">
          <p className="eyebrow">Dashboard</p>
          <h1 className="hero-title" style={{ fontSize: "clamp(2.8rem, 8vw, 4.6rem)" }}>
            Mock data.
          </h1>
          <div className="actions">
            <button
              className="button-primary"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  const result = await fetchLeadPayload();

                  if (result.error) {
                    setErrorMessage(result.error);
                    return;
                  }

                  setErrorMessage(null);
                  setPayload(result.payload);
                });
              }}
              type="button"
            >
              {pending ? "Refreshing..." : "Refresh data"}
            </button>
            <a className="button-secondary" href="/api/mock-data" rel="noreferrer" target="_blank">
              Open JSON
            </a>
          </div>
        </div>

        <aside className="card dashboard-card">
          <p className="eyebrow">Account</p>
          <h2 className="card-title">{viewerLabel}</h2>
          <dl className="meta-list">
            <div>
              <dt>Email</dt>
              <dd>{email}</dd>
            </div>
            <div>
              <dt>Transport</dt>
              <dd>{payload?.transport ?? "cookie session"}</dd>
            </div>
            <div>
              <dt>Last fetch</dt>
              <dd>{payload ? new Date(payload.fetchedAt).toLocaleString() : "Waiting..."}</dd>
            </div>
          </dl>
        </aside>
      </section>

      {errorMessage ? <div className="error-banner">{errorMessage}</div> : null}

      <section className="dashboard-grid">
        <div className="card dashboard-card">
          <p className="eyebrow">Results</p>
          {payload ? (
            <div className="list">
              {payload.leads.map((lead) => (
                <article className="list-item" key={lead.id}>
                  <div className="list-item-header">
                    <div>
                      <h3>{lead.company}</h3>
                      <p className="muted">{lead.label}</p>
                    </div>
                    <span className="score-chip">{lead.score}/100</span>
                  </div>
                  <p className="card-copy">{lead.rationale}</p>
                  <div className="inline-actions">
                    <span className="code-pill">{lead.id}</span>
                    <span className="pill neutral">{lead.priority}</span>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <p className="muted">Loading protected payload...</p>
          )}
        </div>

        <aside className="card dashboard-card">
          <p className="eyebrow">Token</p>
          <div className="page-stack">
            <div>
              <div className="metric">{payload?.leads.length ?? 0}</div>
              <p className="muted">rows</p>
            </div>
            <div>
              <span className="code-pill">Authorization: Bearer ...</span>
            </div>
          </div>
        </aside>
      </section>
    </main>
  );
}
