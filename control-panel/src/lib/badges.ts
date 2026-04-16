export type BadgeTone = "critical" | "warm" | "positive" | "neutral";

export type BadgeDescriptor = {
  id: string;
  label: string;
  tone: BadgeTone;
};

export type UserTagPayload = {
  id: string;
  label: string;
  kind: "manual" | "temporary";
  expiresAt: string | null;
};

export type FollowUpPayload = {
  dueAt: string;
  remindLeadDays: number;
};

export const BADGE_TONES: readonly BadgeTone[] = ["neutral", "warm", "positive", "critical"];
const DAY_IN_MS = 24 * 60 * 60 * 1000;

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function hashString(input: string) {
  let hash = 0;

  for (const character of input) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }

  return hash;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function normalizeBadgeLabel(value: string) {
  return normalizeWhitespace(value);
}

export function normalizeTagLabel(value: string) {
  return normalizeWhitespace(value);
}

export function parseBadgeLabels(value: string | string[]) {
  const parts = Array.isArray(value) ? value : value.split(/[\n,]/);
  const deduped = new Set<string>();

  for (const part of parts) {
    const label = normalizeBadgeLabel(part);

    if (label) {
      deduped.add(label);
    }
  }

  return [...deduped];
}

export function buildTagTone(kind: UserTagPayload["kind"], label: string): BadgeTone {
  if (kind === "temporary") {
    return "warm";
  }

  return BADGE_TONES[hashString(label) % 3] ?? "neutral";
}

export function normalizeName(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const normalized = normalizeWhitespace(value);
  return normalized ? normalized.toLowerCase() : null;
}

export function normalizeLinkedInUrl(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  try {
    const parsed = new URL(value, "https://www.linkedin.com");
    const hostname = parsed.hostname.toLowerCase();

    if (!hostname.endsWith("linkedin.com")) {
      return null;
    }

    const pathname = parsed.pathname
      .split("/")
      .map((segment) => segment.trim())
      .filter(Boolean)
      .map((segment) => segment.toLowerCase())
      .join("/");

    if (!pathname) {
      return null;
    }

    return `https://www.linkedin.com/${pathname}`;
  } catch {
    return null;
  }
}

export function buildBadgeDescriptors(labels: string[]): BadgeDescriptor[] {
  return labels.map((label) => ({
    id: slugify(label) || `badge-${hashString(label)}`,
    label,
    tone: BADGE_TONES[hashString(label) % BADGE_TONES.length] ?? "neutral",
  }));
}

export function isUserTagActive(tag: UserTagPayload, now = new Date()) {
  if (tag.kind !== "temporary" || !tag.expiresAt) {
    return true;
  }

  return new Date(tag.expiresAt).getTime() > now.getTime();
}

export function buildUserTagDescriptor(tag: UserTagPayload): BadgeDescriptor {
  return {
    id: `user-tag-${tag.id}`,
    label: tag.label,
    tone: buildTagTone(tag.kind, tag.label),
  };
}

export function buildFollowUpBadge(followUp: FollowUpPayload | null, now = new Date()) {
  if (!followUp) {
    return null;
  }

  const dueAt = new Date(followUp.dueAt);
  const dueAtMs = dueAt.getTime();

  if (Number.isNaN(dueAtMs)) {
    return null;
  }

  const remindAtMs = dueAtMs - (Math.max(0, followUp.remindLeadDays) * DAY_IN_MS);
  const nowMs = now.getTime();

  if (nowMs < remindAtMs) {
    return null;
  }

  if (nowMs >= dueAtMs) {
    return {
      id: "follow-up-due",
      label: "⌛ Follow Up",
      tone: "critical",
    } satisfies BadgeDescriptor;
  }

  const daysLeft = Math.max(1, Math.ceil((dueAtMs - nowMs) / DAY_IN_MS));

  return {
    id: "follow-up-soon",
    label: `⌛ ${daysLeft}d`,
    tone: "warm",
  } satisfies BadgeDescriptor;
}
