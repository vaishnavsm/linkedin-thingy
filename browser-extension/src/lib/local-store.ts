import browser from "webextension-polyfill";
import {
  type Badge,
  type BadgeMapping,
  type BadgeMutation,
  type BadgePayload,
  normalizeLinkedInUrl,
  normalizeName,
} from "./server";

type StoredBadgeMapping = Omit<BadgeMapping, "badges">;

const STORAGE_KEYS = {
  mappings: "badgeMappings",
  version: "mappingVersion",
} as const;

const BADGE_TONES: readonly Badge["tone"][] = ["neutral", "warm", "positive", "critical"];
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const SYNTHETIC_LINKEDIN_URL_PREFIX = "https://www.linkedin.com/in/local-label-";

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

function createId(prefix: string) {
  return globalThis.crypto?.randomUUID?.() ?? `${prefix}-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
}

function buildSyntheticLinkedInUrl(name: string | null) {
  const slug = slugify(name ?? "") || createId("profile");
  return `${SYNTHETIC_LINKEDIN_URL_PREFIX}${slug}`;
}

function isSyntheticLinkedInUrl(value: string) {
  return value.startsWith(SYNTHETIC_LINKEDIN_URL_PREFIX);
}

function normalizeBadgeLabel(value: string) {
  return normalizeWhitespace(value);
}

function normalizeTagLabel(value: string) {
  return normalizeWhitespace(value);
}

function parseBadgeLabels(value: string | string[]) {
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

function buildBadgeDescriptors(labels: string[]): Badge[] {
  return labels.map((label) => ({
    id: slugify(label) || `badge-${hashString(label)}`,
    label,
    tone: BADGE_TONES[hashString(label) % BADGE_TONES.length] ?? "neutral",
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isActiveTag(tag: StoredBadgeMapping["userTags"][number], now = new Date()) {
  if (tag.kind !== "temporary" || !tag.expiresAt) {
    return true;
  }

  return new Date(tag.expiresAt).getTime() > now.getTime();
}

function pruneExpiredTags(mapping: StoredBadgeMapping, now = new Date()): StoredBadgeMapping {
  return {
    ...mapping,
    userTags: mapping.userTags.filter((tag) => isActiveTag(tag, now)),
  };
}

function normalizeStoredMapping(value: unknown): StoredBadgeMapping | null {
  if (!isRecord(value)) {
    return null;
  }

  const normalizedLinkedinUrl = normalizeLinkedInUrl(
    typeof value.normalizedLinkedinUrl === "string"
      ? value.normalizedLinkedinUrl
      : typeof value.linkedinUrl === "string"
        ? value.linkedinUrl
        : null,
  );

  if (!normalizedLinkedinUrl) {
    return null;
  }

  const normalizedRawLinkedinUrl =
    typeof value.linkedinUrl === "string" ? normalizeLinkedInUrl(value.linkedinUrl) : null;
  const linkedinUrl = normalizedRawLinkedinUrl ?? normalizedLinkedinUrl;
  const name = typeof value.name === "string" ? normalizeWhitespace(value.name) || null : null;
  const badgeLabels = parseBadgeLabels(Array.isArray(value.badgeLabels) ? (value.badgeLabels as string[]) : []);

  const userTags = Array.isArray(value.userTags)
    ? value.userTags
        .map((tag) => {
          if (!isRecord(tag) || typeof tag.label !== "string" || typeof tag.id !== "string") {
            return null;
          }

          const normalizedLabel = normalizeTagLabel(tag.label);

          if (!normalizedLabel) {
            return null;
          }

          return {
            id: tag.id,
            label: normalizedLabel,
            kind: tag.kind === "temporary" ? "temporary" : "manual",
            expiresAt: typeof tag.expiresAt === "string" ? tag.expiresAt : null,
          } satisfies StoredBadgeMapping["userTags"][number];
        })
        .filter((tag): tag is StoredBadgeMapping["userTags"][number] => Boolean(tag))
    : [];

  const followUp =
    isRecord(value.followUp) &&
    typeof value.followUp.dueAt === "string" &&
    typeof value.followUp.remindLeadDays === "number"
      ? {
          dueAt: value.followUp.dueAt,
          remindLeadDays: value.followUp.remindLeadDays,
        }
      : null;

  return pruneExpiredTags({
    id:
      typeof value.id === "string" && value.id
        ? value.id
        : createId("mapping"),
    linkedinUrl,
    normalizedLinkedinUrl,
    name,
    normalizedName: normalizeName(name),
    badgeLabels,
    userTags,
    followUp,
    updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : new Date().toISOString(),
  });
}

function sortMappings(mappings: StoredBadgeMapping[]) {
  return [...mappings].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
}

async function writeStoredMappings(mappings: StoredBadgeMapping[]) {
  await browser.storage.local.set({
    [STORAGE_KEYS.mappings]: sortMappings(mappings),
    [STORAGE_KEYS.version]: Date.now(),
  });
}

async function readStoredMappings(): Promise<StoredBadgeMapping[]> {
  const stored = await browser.storage.local.get([STORAGE_KEYS.mappings]);
  const rawMappings: unknown[] = Array.isArray(stored[STORAGE_KEYS.mappings])
    ? (stored[STORAGE_KEYS.mappings] as unknown[])
    : [];
  const mappings = rawMappings
    .map((mapping: unknown) => normalizeStoredMapping(mapping))
    .filter((mapping: StoredBadgeMapping | null): mapping is StoredBadgeMapping => Boolean(mapping));
  const prunedMappings = mappings.map((mapping: StoredBadgeMapping) => pruneExpiredTags(mapping));

  if (JSON.stringify(mappings) !== JSON.stringify(prunedMappings)) {
    await writeStoredMappings(prunedMappings);
  }

  return sortMappings(prunedMappings);
}

function toBadgeMapping(mapping: StoredBadgeMapping): BadgeMapping {
  return {
    ...mapping,
    badges: buildBadgeDescriptors(mapping.badgeLabels),
  };
}

export async function readBadgePayload(): Promise<BadgePayload> {
  const mappings = await readStoredMappings();

  return {
    viewer: "Local extension storage",
    mappings: mappings.map(toBadgeMapping),
  };
}

export async function readBadgeMappings() {
  const payload = await readBadgePayload();
  return payload.mappings;
}

export async function saveBadgeMapping(input: {
  linkedinUrl: string;
  name?: string | null;
  badges: string | string[];
}) {
  const normalizedLinkedinUrl = normalizeLinkedInUrl(input.linkedinUrl);

  if (!normalizedLinkedinUrl) {
    throw new Error("A valid LinkedIn URL is required.");
  }

  const badgeLabels = parseBadgeLabels(input.badges);

  if (badgeLabels.length === 0) {
    throw new Error("At least one badge is required.");
  }

  const name = normalizeWhitespace(input.name ?? "") || null;
  const normalizedName = normalizeName(name);
  const mappings = await readStoredMappings();
  let existingIndex = mappings.findIndex(
    (mapping) => mapping.normalizedLinkedinUrl === normalizedLinkedinUrl,
  );

  if (existingIndex < 0 && normalizedName) {
    const nameMatches = mappings.filter((mapping) => mapping.normalizedName === normalizedName);

    if (nameMatches.length === 1 && isSyntheticLinkedInUrl(nameMatches[0].normalizedLinkedinUrl)) {
      existingIndex = mappings.findIndex((mapping) => mapping.id === nameMatches[0].id);
    }
  }

  const now = new Date().toISOString();
  const nextMapping: StoredBadgeMapping = {
    id: existingIndex >= 0 ? mappings[existingIndex].id : createId("mapping"),
    linkedinUrl: normalizedLinkedinUrl,
    normalizedLinkedinUrl,
    name,
    normalizedName,
    badgeLabels,
    userTags: existingIndex >= 0 ? mappings[existingIndex].userTags : [],
    followUp: existingIndex >= 0 ? mappings[existingIndex].followUp : null,
    updatedAt: now,
  };

  const nextMappings =
    existingIndex >= 0
      ? mappings.map((mapping, index) => (index === existingIndex ? nextMapping : mapping))
      : [nextMapping, ...mappings];

  await writeStoredMappings(nextMappings);
  return readBadgePayload();
}

export async function ensureBadgeMapping(input: {
  linkedinUrl?: string | null;
  name?: string | null;
}) {
  const normalizedLinkedinUrl = normalizeLinkedInUrl(input.linkedinUrl ?? null);
  const normalizedName = normalizeName(input.name);

  if (!normalizedLinkedinUrl && !normalizedName) {
    throw new Error("Unable to identify this LinkedIn conversation.");
  }

  const mappings = await readStoredMappings();

  if (normalizedLinkedinUrl) {
    const byUrl = mappings.find((mapping) => mapping.normalizedLinkedinUrl === normalizedLinkedinUrl);

    if (byUrl) {
      return toBadgeMapping(byUrl);
    }
  }

  const byName =
    normalizedName
      ? mappings.filter((mapping) => mapping.normalizedName === normalizedName)
      : [];

  if (byName.length === 1) {
    const mapping = byName[0];

    if (
      normalizedLinkedinUrl &&
      isSyntheticLinkedInUrl(mapping.normalizedLinkedinUrl) &&
      !mappings.some((candidate) => candidate.normalizedLinkedinUrl === normalizedLinkedinUrl)
    ) {
      const upgradedMapping: StoredBadgeMapping = {
        ...mapping,
        linkedinUrl: normalizedLinkedinUrl,
        normalizedLinkedinUrl,
        name: input.name?.trim() || mapping.name,
        normalizedName: normalizeName(input.name?.trim() || mapping.name),
        updatedAt: new Date().toISOString(),
      };

      await writeStoredMappings(
        mappings.map((candidate) => (candidate.id === mapping.id ? upgradedMapping : candidate)),
      );

      return toBadgeMapping(upgradedMapping);
    }

    return toBadgeMapping(mapping);
  }

  const name = input.name?.trim() || null;
  const syntheticLinkedinUrl = normalizedLinkedinUrl ?? buildSyntheticLinkedInUrl(name);
  const nextMapping: StoredBadgeMapping = {
    id: createId("mapping"),
    linkedinUrl: syntheticLinkedinUrl,
    normalizedLinkedinUrl: syntheticLinkedinUrl,
    name,
    normalizedName: normalizeName(name),
    badgeLabels: [],
    userTags: [],
    followUp: null,
    updatedAt: new Date().toISOString(),
  };

  await writeStoredMappings([nextMapping, ...mappings]);
  return toBadgeMapping(nextMapping);
}

export async function deleteBadgeMapping(mappingId: string) {
  const mappings = await readStoredMappings();
  await writeStoredMappings(mappings.filter((mapping) => mapping.id !== mappingId));
  return readBadgePayload();
}

function assertPositiveInteger(value: number, message: string) {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(message);
  }
}

function assertNonNegativeInteger(value: number, message: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(message);
  }
}

export async function mutateBadgeMapping(mutation: BadgeMutation) {
  const mappings = await readStoredMappings();
  const mappingIndex = mappings.findIndex((mapping) => mapping.id === mutation.mappingId);

  if (mappingIndex < 0) {
    throw new Error("Unable to find that badge mapping.");
  }

  const current = mappings[mappingIndex];
  const next: StoredBadgeMapping = {
    ...current,
    userTags: [...current.userTags],
    followUp: current.followUp ? { ...current.followUp } : null,
    updatedAt: new Date().toISOString(),
  };

  if (mutation.type === "add-tag") {
    const label = normalizeTagLabel(mutation.label);

    if (!label) {
      throw new Error("A tag label is required.");
    }

    const existingIndex = next.userTags.findIndex(
      (tag) => tag.kind === "manual" && tag.label.toLowerCase() === label.toLowerCase(),
    );

    if (existingIndex >= 0) {
      next.userTags[existingIndex] = {
        ...next.userTags[existingIndex],
        label,
        expiresAt: null,
      };
    } else {
      next.userTags.push({
        id: createId("tag"),
        label,
        kind: "manual",
        expiresAt: null,
      });
    }
  }

  if (mutation.type === "add-temporary-tag") {
    const label = normalizeTagLabel(mutation.label);
    const days = mutation.days;

    if (!label) {
      throw new Error("A temporary tag label is required.");
    }

    assertPositiveInteger(days, "Temporary tags need a whole number of days.");

    const expiresAt = new Date(Date.now() + days * DAY_IN_MS).toISOString();
    const existingIndex = next.userTags.findIndex(
      (tag) => tag.kind === "temporary" && tag.label.toLowerCase() === label.toLowerCase(),
    );

    if (existingIndex >= 0) {
      next.userTags[existingIndex] = {
        ...next.userTags[existingIndex],
        label,
        expiresAt,
      };
    } else {
      next.userTags.push({
        id: createId("tag"),
        label,
        kind: "temporary",
        expiresAt,
      });
    }
  }

  if (mutation.type === "set-follow-up") {
    assertPositiveInteger(
      mutation.dueInDays,
      "Follow-up days must be a whole number greater than zero.",
    );
    assertNonNegativeInteger(
      mutation.remindLeadDays,
      "Early reminder days must be zero or more.",
    );

    if (mutation.remindLeadDays > mutation.dueInDays) {
      throw new Error("Early reminder days cannot exceed the follow-up days.");
    }

    next.followUp = {
      dueAt: new Date(Date.now() + mutation.dueInDays * DAY_IN_MS).toISOString(),
      remindLeadDays: mutation.remindLeadDays,
    };
  }

  if (mutation.type === "delete-tag") {
    next.userTags = next.userTags.filter((tag) => tag.id !== mutation.tagId);
  }

  if (mutation.type === "clear-follow-up") {
    next.followUp = null;
  }

  const nextMappings = mappings.map((mapping, index) => (index === mappingIndex ? next : mapping));
  await writeStoredMappings(nextMappings);
  return readBadgePayload();
}
