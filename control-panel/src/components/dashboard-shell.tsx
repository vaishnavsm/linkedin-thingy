"use client";

import Link from "next/link";
import { FormEvent, useState } from "react";
import {
  type FollowUpPayload,
  type UserTagPayload,
  buildFollowUpBadge,
  buildUserTagDescriptor,
} from "@/lib/badges";
import { SignOutButton } from "@/components/sign-out-button";

type BadgeTone = "critical" | "warm" | "positive" | "neutral";

type Badge = {
  id: string;
  label: string;
  tone: BadgeTone;
};

type BadgeMapping = {
  id: string;
  linkedinUrl: string;
  normalizedLinkedinUrl: string;
  name: string | null;
  normalizedName: string | null;
  badgeLabels: string[];
  badges: Badge[];
  userTags: UserTagPayload[];
  followUp: FollowUpPayload | null;
  updatedAt: string;
};

type BadgePayload = {
  viewer: string;
  mappings: BadgeMapping[];
};

type DashboardShellProps = {
  viewerLabel: string;
  email: string;
  initialMappings: BadgeMapping[];
};

async function readJson(response: Response) {
  return (await response.json().catch(() => null)) as { error?: string } | BadgePayload | null;
}

async function fetchBadgePayload() {
  const response = await fetch("/api/badges", {
    cache: "no-store",
  });

  const body = await readJson(response);

  if (!response.ok) {
    return {
      error: body && "error" in body && typeof body.error === "string" ? body.error : "Unable to fetch badges.",
      payload: null,
    };
  }

  return {
    error: null,
    payload: body as BadgePayload,
  };
}

function describeFollowUp(followUp: FollowUpPayload) {
  const activeBadge = buildFollowUpBadge(followUp);

  if (activeBadge) {
    return activeBadge.label;
  }

  return `Due ${new Date(followUp.dueAt).toLocaleDateString()} and showing ${followUp.remindLeadDays} day(s) early.`;
}

export function DashboardShell({ viewerLabel, email, initialMappings }: DashboardShellProps) {
  const [mappings, setMappings] = useState(initialMappings);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null);
  const [formState, setFormState] = useState({
    linkedinUrl: "",
    name: "",
    badges: "",
  });

  async function refreshMappings(nextStatusMessage?: string) {
    setIsRefreshing(true);
    const result = await fetchBadgePayload();
    setIsRefreshing(false);

    if (result.error) {
      setErrorMessage(result.error);
      return;
    }

    setErrorMessage(null);
    setStatusMessage(nextStatusMessage ?? "Badge mappings refreshed.");
    setMappings(result.payload?.mappings ?? []);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/badges", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          linkedinUrl: formState.linkedinUrl,
          name: formState.name || null,
          badges: formState.badges,
        }),
      });

      const body = await readJson(response);

      if (!response.ok) {
        setErrorMessage(
          body && "error" in body && typeof body.error === "string"
            ? body.error
            : "Unable to save the badge mapping.",
        );
        return;
      }

      setMappings((body as BadgePayload).mappings);
      setStatusMessage("Badge mapping saved.");
      setFormState({
        linkedinUrl: "",
        name: "",
        badges: "",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setActiveActionKey(`mapping:${id}`);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(`/api/badges?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });

      const body = await readJson(response);

      if (!response.ok) {
        setErrorMessage(
          body && "error" in body && typeof body.error === "string"
            ? body.error
            : "Unable to delete the badge mapping.",
        );
        return;
      }

      setMappings((body as BadgePayload).mappings);
      setStatusMessage("Badge mapping removed.");
    } finally {
      setActiveActionKey(null);
    }
  }

  async function handleMutation(
    mutation: Record<string, string | number>,
    nextStatusMessage: string,
    activeKey: string,
  ) {
    setActiveActionKey(activeKey);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch("/api/badges", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(mutation),
      });

      const body = await readJson(response);

      if (!response.ok) {
        setErrorMessage(
          body && "error" in body && typeof body.error === "string"
            ? body.error
            : "Unable to update the badge mapping.",
        );
        return;
      }

      setMappings((body as BadgePayload).mappings);
      setStatusMessage(nextStatusMessage);
    } finally {
      setActiveActionKey(null);
    }
  }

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
          <p className="eyebrow">Badge control panel</p>
          <h1 className="hero-title" style={{ fontSize: "clamp(2.6rem, 7vw, 4.4rem)" }}>
            Server-backed LinkedIn badges.
          </h1>
          <p className="lede">
            The browser extension now reads your profile mappings from this server and can layer
            user-managed tags, temporary tags, and follow-up reminders on top of the static badge
            set for each LinkedIn profile.
          </p>
          <div className="actions">
            <button
              className="button-primary"
              disabled={isRefreshing}
              onClick={() => {
                void refreshMappings("Badge mappings refreshed.");
              }}
              type="button"
            >
              {isRefreshing ? "Refreshing..." : "Refresh list"}
            </button>
            <a className="button-secondary" href="/api/badges" rel="noreferrer" target="_blank">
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
              <dt>Auth</dt>
              <dd>HTTP-only session cookies</dd>
            </div>
            <div>
              <dt>Mappings</dt>
              <dd>{mappings.length}</dd>
            </div>
          </dl>
        </aside>
      </section>

      {errorMessage ? <div className="error-banner">{errorMessage}</div> : null}
      {statusMessage ? <div className="success-banner">{statusMessage}</div> : null}

      <section className="dashboard-grid">
        <div className="card dashboard-card">
          <div>
            <p className="eyebrow">Create or update</p>
            <h2 className="card-title">URL to badges</h2>
            <p className="card-copy">
              Save one mapping per LinkedIn URL. Tags, temporary tags, and follow-ups are managed
              from the extension action menu and stored against the same mapping.
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            <div className="form-row">
              <label htmlFor="linkedin-url">LinkedIn URL</label>
              <input
                id="linkedin-url"
                placeholder="https://www.linkedin.com/in/ada-lovelace/"
                required
                type="url"
                value={formState.linkedinUrl}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    linkedinUrl: event.target.value,
                  }))
                }
              />
            </div>

            <div className="form-row">
              <label htmlFor="fallback-name">Fallback name</label>
              <input
                id="fallback-name"
                placeholder="Ada Lovelace"
                value={formState.name}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
              />
            </div>

            <div className="form-row">
              <label htmlFor="badges">Badges</label>
              <input
                id="badges"
                placeholder="Warm, Follow Up, Priority"
                required
                value={formState.badges}
                onChange={(event) =>
                  setFormState((current) => ({
                    ...current,
                    badges: event.target.value,
                  }))
                }
              />
            </div>

            <div className="inline-actions">
              <button className="button-primary" disabled={isSaving} type="submit">
                {isSaving ? "Saving..." : "Save mapping"}
              </button>
              <button
                className="button-secondary"
                disabled={isSaving}
                onClick={() => {
                  setFormState({
                    linkedinUrl: "",
                    name: "",
                    badges: "",
                  });
                }}
                type="button"
              >
                Reset form
              </button>
            </div>
          </form>
        </div>

        <aside className="card dashboard-card">
          <div>
            <p className="eyebrow">Extension behavior</p>
            <h2 className="card-title">Matching order</h2>
          </div>
          <div className="page-stack">
            <span className="pill">1. Exact normalized LinkedIn URL</span>
            <span className="pill neutral">2. Fallback normalized name</span>
            <span className="pill neutral">3. Action menu adds tags and reminders on top</span>
            <span className="code-pill">Fetches /api/badges with session cookies</span>
          </div>
        </aside>
      </section>

      <section className="card dashboard-card">
        <div className="list-item-header">
          <div>
            <p className="eyebrow">Current mappings</p>
            <h2 className="card-title">What the extension sees</h2>
          </div>
          <span className="score-chip">{mappings.length} rows</span>
        </div>

        {mappings.length > 0 ? (
          <div className="list">
            {mappings.map((mapping) => (
              <article className="list-item" key={mapping.id}>
                <div className="list-item-header">
                  <div className="page-stack">
                    <a
                      className="mapping-link"
                      href={mapping.linkedinUrl}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {mapping.linkedinUrl}
                    </a>
                    <p className="muted">
                      {mapping.name ? `Fallback name: ${mapping.name}` : "No fallback name saved."}
                    </p>
                  </div>
                  <div className="inline-actions">
                    <button
                      className="button-secondary"
                      onClick={() => {
                        setFormState({
                          linkedinUrl: mapping.linkedinUrl,
                          name: mapping.name ?? "",
                          badges: mapping.badgeLabels.join(", "),
                        });
                        setStatusMessage("Loaded mapping into the form.");
                      }}
                      type="button"
                    >
                      Edit
                    </button>
                    <button
                      className="button-ghost destructive-button"
                      disabled={activeActionKey === `mapping:${mapping.id}`}
                      onClick={() => {
                        void handleDelete(mapping.id);
                      }}
                      type="button"
                    >
                      {activeActionKey === `mapping:${mapping.id}` ? "Removing..." : "Delete"}
                    </button>
                  </div>
                </div>

                <div className="page-stack">
                  <div className="page-stack" style={{ gap: "0.45rem" }}>
                    <p className="muted">Static badges</p>
                    <div className="inline-actions">
                      {mapping.badges.map((badge) => (
                        <span className={`pill badge-pill badge-pill--${badge.tone}`} key={badge.id}>
                          {badge.label}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="page-stack" style={{ gap: "0.45rem" }}>
                    <p className="muted">User tags</p>
                    {mapping.userTags.length > 0 ? (
                      <div className="inline-actions">
                        {mapping.userTags.map((tag) => {
                          const descriptor = buildUserTagDescriptor(tag);
                          const activeKey = `tag:${tag.id}`;

                          return (
                            <span
                              className={`pill badge-pill badge-pill--${descriptor.tone} removable-pill`}
                              key={tag.id}
                            >
                              {tag.label}
                              {tag.kind === "temporary" && tag.expiresAt ? (
                                <span className="pill-note">
                                  until {new Date(tag.expiresAt).toLocaleDateString()}
                                </span>
                              ) : null}
                              <button
                                aria-label={`Remove ${tag.label}`}
                                className="pill-dismiss"
                                disabled={activeActionKey === activeKey}
                                onClick={() => {
                                  void handleMutation(
                                    {
                                      type: "delete-tag",
                                      mappingId: mapping.id,
                                      tagId: tag.id,
                                    },
                                    "Tag removed.",
                                    activeKey,
                                  );
                                }}
                                type="button"
                              >
                                x
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="muted">No user tags saved yet.</p>
                    )}
                  </div>

                  <div className="page-stack" style={{ gap: "0.45rem" }}>
                    <p className="muted">Follow-up</p>
                    {mapping.followUp ? (
                      <div className="inline-actions">
                        <span className="pill badge-pill badge-pill--warm removable-pill">
                          {describeFollowUp(mapping.followUp)}
                          <button
                            aria-label="Clear follow-up"
                            className="pill-dismiss"
                            disabled={activeActionKey === `follow-up:${mapping.id}`}
                            onClick={() => {
                              void handleMutation(
                                {
                                  type: "clear-follow-up",
                                  mappingId: mapping.id,
                                },
                                "Follow-up cleared.",
                                `follow-up:${mapping.id}`,
                              );
                            }}
                            type="button"
                          >
                            x
                          </button>
                        </span>
                      </div>
                    ) : (
                      <p className="muted">No follow-up scheduled.</p>
                    )}
                  </div>
                </div>

                <div className="inline-actions">
                  <span className="code-pill">{mapping.normalizedLinkedinUrl}</span>
                  <span className="pill neutral">
                    Updated {new Date(mapping.updatedAt).toLocaleString()}
                  </span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <p className="muted">
            No badge mappings yet. Add one above and the extension will start rendering it after
            the next refresh.
          </p>
        )}
      </section>
    </main>
  );
}
