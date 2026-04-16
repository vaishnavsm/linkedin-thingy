export type BadgeTone = "critical" | "warm" | "positive" | "neutral";

export type Badge = {
  id: string;
  label: string;
  tone: BadgeTone;
};

export type UserTagKind = "manual" | "temporary";

export type UserTag = {
  id: string;
  label: string;
  kind: UserTagKind;
  expiresAt: string | null;
};

export type FollowUp = {
  dueAt: string;
  remindLeadDays: number;
};

export type BadgeMapping = {
  id: string;
  linkedinUrl: string;
  normalizedLinkedinUrl: string;
  name: string | null;
  normalizedName: string | null;
  badgeLabels: string[];
  badges: Badge[];
  userTags: UserTag[];
  followUp: FollowUp | null;
  updatedAt: string;
};

export type BadgePayload = {
  viewer: string;
  mappings: BadgeMapping[];
};

export type BadgeMutation =
  | {
      type: "add-tag";
      mappingId: string;
      label: string;
    }
  | {
      type: "add-temporary-tag";
      mappingId: string;
      label: string;
      days: number;
    }
  | {
      type: "set-follow-up";
      mappingId: string;
      dueInDays: number;
      remindLeadDays: number;
    }
  | {
      type: "delete-tag";
      mappingId: string;
      tagId: string;
    }
  | {
      type: "clear-follow-up";
      mappingId: string;
    };

export type BadgeCatalogResponse = {
  authorized: boolean;
  mappings: BadgeMapping[];
};

export function normalizeName(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const normalized = value.replace(/\s+/g, " ").trim().toLowerCase();
  return normalized || null;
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
