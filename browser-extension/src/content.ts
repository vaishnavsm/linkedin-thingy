import browser from "webextension-polyfill";
import { ensureBadgeMapping } from "./lib/local-store";
import {
  type Badge,
  type BadgeCatalogResponse,
  type BadgeMapping,
  type BadgeMutation,
  type FollowUp,
  type UserTag,
  normalizeLinkedInUrl as normalizeStoredLinkedInUrl,
  normalizeName as normalizeStoredName,
} from "./lib/server";

export {};

type IdentityMatch = {
  identity: string;
  normalizedIdentity: string | null;
  host: HTMLElement | null;
};

type BadgeCatalog = {
  authorized: boolean;
  mappings: BadgeMapping[];
  byUrl: Map<string, BadgeMapping>;
  byName: Map<string, BadgeMapping>;
};

type RenderableChip = {
  badge: Badge;
  key: string;
  note: string | null;
  removeMutation: BadgeMutation | null;
};

type ActionContext = {
  linkedinUrl: string | null;
  mappingId: string | null;
  name: string | null;
  surfaceKey: string;
};

type ModalField = {
  defaultValue?: string;
  label: string;
  min?: number;
  name: string;
  placeholder?: string;
  required?: boolean;
  type: "number" | "text";
};

const LABEL_ROW_SELECTOR = '[data-linkedin-label-row="true"]';
const PANEL_CARD_SELECTOR = '[data-linkedin-label-panel="true"]';
const FILTER_BAR_SELECTOR = '[data-linkedin-label-filter="true"]';
const PROFILE_LINK_SELECTOR = [
  'a[href*="/in/"]',
  'a[href*="/company/"]',
  'a[href*="/school/"]',
  'a[href*="linkedin.com/in/"]',
  'a[href*="linkedin.com/company/"]',
  'a[href*="linkedin.com/school/"]',
].join(",");
const CONVERSATION_ROOT_SELECTOR = [
  "li.msg-overlay-list-bubble__convo-card",
  "div.msg-overlay-list-bubble__convo-card",
  "li.msg-conversation-listitem",
  "div.msg-conversation-listitem",
  "article.msg-conversation-listitem",
  "li.msg-conversations-container__convo-item",
  "div.msg-conversations-container__convo-item",
  "[data-view-name='messages-list'] li",
  ".msg-conversations-container__conversations-list li",
  ".msg-overlay-list-bubble__content li",
].join(",");
const DETAILS_PANEL_SELECTOR = [
  ".msg-thread__right-rail",
  ".msg-thread__conversation-details",
  ".msg-overlay-list-bubble__conversation-panel",
  ".msg-thread__member-profile",
  ".msg-thread__profile-panel",
  "[data-view-name='message-thread-details']",
  "[data-view-name='conversation-details']",
  "[role='complementary']",
  "aside",
].join(",");
const TRIGGER_SELECTOR = [
  'a[href*="/messaging"]',
  'button[aria-label*="message" i]',
  'button[aria-label*="conversation" i]',
].join(",");
const NAME_HOST_SELECTOR = ["h2", "h3", "h4", "strong", "span", "div", "p", "img[alt]"].join(",");
const PREFERRED_PLACEMENT_HOST_SELECTOR = ".msg-conversation-card__content--selectable";
const MESSAGING_SHELL_SELECTOR = [
  ".msg-overlay-list-bubble",
  ".msg-conversations-container",
  ".msg-overlay-conversations-container",
  ".msg-thread",
  "[data-view-name='messages-list']",
].join(",");
const NAME_SELECTORS = [
  ".msg-overlay-list-bubble__participant-names",
  ".msg-conversation-listitem__participant-names",
  ".msg-conversation-card__participant-names",
  ".artdeco-entity-lockup__title",
  "[data-anonymize='person-name']",
  "[role='heading']",
  "strong",
  "h2",
  "h3",
  "h4",
  "img[alt]",
].join(",");
const BADGE_CACHE_TTL_MS = 60_000;
const DAY_IN_MS = 24 * 60 * 60 * 1000;
const MESSAGE_TAG_FILTER_STORAGE_KEY = "messageTagFilter";
const FILTERED_CONVERSATION_CLASS = "linkedin-label-conversation--filtered";
const KNOWN_CONVERSATION_DATASET_KEY = "linkedinLabelKnownConversation";

let syncScheduled = false;
let syncInFlight = false;
let rerunRequested = false;
let forceCatalogRefresh = false;
let badgeCatalogCache: BadgeCatalog | null = null;
let badgeCatalogFetchedAt = 0;
let badgeCatalogPromise: Promise<BadgeCatalog> | null = null;
let activeMenuContainer: HTMLElement | null = null;
let activeMenuPopover: HTMLElement | null = null;
let activeModal: HTMLElement | null = null;
let activeMessageTagFilters: string[] = [];
let messageTagFilterLoaded = false;
let messageTagFilterPromise: Promise<void> | null = null;
const knownConversationRoots = new Set<HTMLElement>();

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeTagFilterValue(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  const normalized = normalizeWhitespace(value).toLowerCase();
  return normalized || null;
}

function normalizeTagFilterValues(value: unknown) {
  const values =
    typeof value === "string"
      ? [value]
      : Array.isArray(value)
        ? value.filter((item): item is string => typeof item === "string")
        : [];
  const deduped = new Set<string>();

  for (const item of values) {
    const normalized = normalizeTagFilterValue(item);

    if (normalized) {
      deduped.add(normalized);
    }
  }

  return [...deduped].sort((left, right) => left.localeCompare(right));
}

function areTagFilterValuesEqual(left: string[], right: string[]) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function normalizeIdentityLabel(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  let normalized = normalizeWhitespace(value);
  normalized = normalized
    .replace(/^conversation with\s+/i, "")
    .replace(/^messaging with\s+/i, "")
    .replace(/^message\s+/i, "")
    .replace(/^profile photo of\s+/i, "")
    .replace(/^profile picture of\s+/i, "")
    .replace(/^avatar for\s+/i, "")
    .replace(/\s+\d+\s+unread.*$/i, "")
    .replace(/\s*·\s*you$/i, "")
    .replace(/\s*[,|].*$/, "")
    .replace(/\.$/, "");

  if (!normalized || normalized.length < 2 || normalized.length > 80) {
    return null;
  }

  if (!/[\p{L}\p{N}]/u.test(normalized)) {
    return null;
  }

  return normalized;
}

function splitTextLines(value: string | null | undefined) {
  if (!value) {
    return [];
  }

  return value
    .split("\n")
    .map((part) => normalizeWhitespace(part))
    .filter(Boolean);
}

function hashString(input: string) {
  let hash = 0;

  for (const character of input) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }

  return hash;
}

function emptyBadgeCatalog(authorized: boolean): BadgeCatalog {
  return {
    authorized,
    mappings: [],
    byUrl: new Map<string, BadgeMapping>(),
    byName: new Map<string, BadgeMapping>(),
  };
}

function buildBadgeCatalog(mappings: BadgeMapping[]) {
  const byUrl = new Map<string, BadgeMapping>();
  const byNameCandidates = new Map<string, BadgeMapping[]>();

  for (const mapping of mappings) {
    if (mapping.normalizedLinkedinUrl) {
      byUrl.set(mapping.normalizedLinkedinUrl, mapping);
    }

    const normalizedName = mapping.normalizedName ?? normalizeStoredName(mapping.name);

    if (!normalizedName) {
      continue;
    }

    const existing = byNameCandidates.get(normalizedName) ?? [];
    existing.push(mapping);
    byNameCandidates.set(normalizedName, existing);
  }

  const byName = new Map<string, BadgeMapping>();

  for (const [normalizedName, candidates] of byNameCandidates.entries()) {
    if (candidates.length === 1) {
      byName.set(normalizedName, candidates[0]);
    }
  }

  return {
    authorized: true,
    mappings,
    byUrl,
    byName,
  } satisfies BadgeCatalog;
}

async function fetchBadgeCatalogFromServer() {
  const response = (await browser.runtime.sendMessage({
    type: "linkedin-label:get-badge-catalog",
  })) as BadgeCatalogResponse | undefined;

  if (!response) {
    throw new Error("Badge catalog request returned no response.");
  }

  if (response.authorized === false) {
    return emptyBadgeCatalog(false);
  }

  if (!Array.isArray(response.mappings)) {
    throw new Error("Badge catalog response did not include mappings.");
  }

  return buildBadgeCatalog(response.mappings);
}

async function getBadgeCatalog(forceRefresh = false) {
  const isFresh = Date.now() - badgeCatalogFetchedAt < BADGE_CACHE_TTL_MS;

  if (!forceRefresh && badgeCatalogCache && isFresh) {
    return badgeCatalogCache;
  }

  if (!forceRefresh && badgeCatalogPromise) {
    return badgeCatalogPromise;
  }

  badgeCatalogPromise = (async () => {
    try {
      const nextCatalog = await fetchBadgeCatalogFromServer();
      badgeCatalogCache = nextCatalog;
      badgeCatalogFetchedAt = Date.now();
      return nextCatalog;
    } catch {
      if (badgeCatalogCache) {
        return badgeCatalogCache;
      }

      return emptyBadgeCatalog(false);
    } finally {
      badgeCatalogPromise = null;
    }
  })();

  return badgeCatalogPromise;
}

async function ensureMessageTagFilterLoaded() {
  if (messageTagFilterLoaded) {
    return;
  }

  if (messageTagFilterPromise) {
    return messageTagFilterPromise;
  }

  messageTagFilterPromise = (async () => {
    try {
      const stored = await browser.storage.local.get([MESSAGE_TAG_FILTER_STORAGE_KEY]);
      activeMessageTagFilters = normalizeTagFilterValues(stored[MESSAGE_TAG_FILTER_STORAGE_KEY]);
      messageTagFilterLoaded = true;
    } finally {
      messageTagFilterPromise = null;
    }
  })();

  return messageTagFilterPromise;
}

async function setActiveMessageTagFilters(nextFilters: string[]) {
  const normalizedNextFilters = normalizeTagFilterValues(nextFilters);

  if (areTagFilterValuesEqual(normalizedNextFilters, activeMessageTagFilters) && messageTagFilterLoaded) {
    return;
  }

  activeMessageTagFilters = normalizedNextFilters;
  messageTagFilterLoaded = true;

  if (normalizedNextFilters.length > 0) {
    await browser.storage.local.set({
      [MESSAGE_TAG_FILTER_STORAGE_KEY]: normalizedNextFilters,
    });
  } else {
    await browser.storage.local.remove(MESSAGE_TAG_FILTER_STORAGE_KEY);
  }

  scheduleSync();
}

async function mutateBadgeMapping(mutation: BadgeMutation) {
  const response = (await browser.runtime.sendMessage({
    type: "linkedin-label:mutate-badge-mapping",
    mutation,
  })) as BadgeCatalogResponse | undefined;

  if (!response) {
    throw new Error("Mutation request returned no response.");
  }

  if (response.authorized === false) {
    throw new Error("Your session has expired. Sign in again in the extension popup.");
  }

  badgeCatalogCache = buildBadgeCatalog(response.mappings);
  badgeCatalogFetchedAt = Date.now();
  scheduleSync();
}

function isProfileLinkedInUrl(value: string) {
  try {
    const parsed = new URL(value, "https://www.linkedin.com");
    const pathname = parsed.pathname.toLowerCase();
    return pathname.includes("/in/") || pathname.includes("/company/") || pathname.includes("/school/");
  } catch {
    return false;
  }
}

function extractLinkedInUrl(root: HTMLElement, host: HTMLElement | null) {
  const anchors: HTMLAnchorElement[] = [];
  const seen = new Set<HTMLAnchorElement>();

  const addAnchor = (candidate: Element | null) => {
    if (!(candidate instanceof HTMLAnchorElement) || seen.has(candidate)) {
      return;
    }

    seen.add(candidate);
    anchors.push(candidate);
  };

  addAnchor(host?.closest("a[href]") ?? null);

  for (const candidate of Array.from(root.querySelectorAll<HTMLAnchorElement>(PROFILE_LINK_SELECTOR))) {
    addAnchor(candidate);
  }

  for (const anchor of anchors) {
    const href = anchor.href || anchor.getAttribute("href");

    if (!href || !isProfileLinkedInUrl(href)) {
      continue;
    }

    const normalizedLinkedInUrl = normalizeStoredLinkedInUrl(href);

    if (normalizedLinkedInUrl) {
      return normalizedLinkedInUrl;
    }
  }

  return null;
}

function findMatchingMapping(
  catalog: BadgeCatalog,
  linkedinUrl: string | null,
  normalizedIdentity: string | null,
) {
  if (linkedinUrl) {
    const byUrlMatch = catalog.byUrl.get(linkedinUrl);

    if (byUrlMatch) {
      return byUrlMatch;
    }
  }

  if (normalizedIdentity) {
    const byNameMatch = catalog.byName.get(normalizedIdentity);

    if (byNameMatch) {
      return byNameMatch;
    }
  }

  return null;
}

function isVisible(element: HTMLElement) {
  if (!element.isConnected || element.getAttribute("aria-hidden") === "true") {
    return false;
  }

  const styles = window.getComputedStyle(element);

  if (styles.display === "none" || styles.visibility === "hidden") {
    return false;
  }

  return element.getClientRects().length > 0;
}

function isLikelyMessagingExperience() {
  if (window.location.pathname.startsWith("/messaging")) {
    return true;
  }

  if (document.querySelector(MESSAGING_SHELL_SELECTOR)) {
    return true;
  }

  const pageText = document.body ? normalizeWhitespace(document.body.innerText) : "";

  if (!pageText) {
    return false;
  }

  return pageText.includes("Search messages") || (pageText.includes("Focused") && pageText.includes("Other"));
}

function isLikelyAvatar(image: HTMLImageElement) {
  if (!isVisible(image)) {
    return false;
  }

  const rect = image.getBoundingClientRect();

  if (rect.width < 28 || rect.width > 96 || rect.height < 28 || rect.height > 96) {
    return false;
  }

  const alt = normalizeIdentityLabel(image.alt);

  if (alt && /(logo|icon|badge|linkedin|trustd)/i.test(alt)) {
    return false;
  }

  return true;
}

function isLikelyName(value: string | null) {
  if (!value) {
    return false;
  }

  if (value.length < 2 || value.length > 48) {
    return false;
  }

  if (/[:@]/.test(value) || /\d{1,2}\s*(min|hr|day|week|month|year)/i.test(value)) {
    return false;
  }

  if (
    /^(Messaging|Focused|Other|Jobs|Unread|Search messages|Sponsored|You|TrustD|LinkedIn Label)$/i.test(
      value,
    )
  ) {
    return false;
  }

  if (/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/i.test(value)) {
    return false;
  }

  return /[\p{L}]/u.test(value);
}

function isLikelyConversationRow(root: HTMLElement, avatar?: HTMLImageElement) {
  if (!isVisible(root)) {
    return false;
  }

  if (root.matches("img, svg, input, form, header, nav, main")) {
    return false;
  }

  const rect = root.getBoundingClientRect();

  if (rect.width < 180 || rect.width > 700 || rect.height < 56 || rect.height > 260) {
    return false;
  }

  const textLines = splitTextLines(root.innerText);

  if (textLines.length === 0) {
    return false;
  }

  const joinedText = textLines.join(" ");

  if (/Search messages/i.test(joinedText)) {
    return false;
  }

  if (/^(Messaging|Focused|Other|Jobs|Unread)$/i.test(joinedText)) {
    return false;
  }

  const rowAvatar = avatar ?? root.querySelector("img");

  if (!(rowAvatar instanceof HTMLImageElement) || !isLikelyAvatar(rowAvatar)) {
    return false;
  }

  const avatarRect = rowAvatar.getBoundingClientRect();

  return avatarRect.left - rect.left < 96;
}

function readElementIdentity(element: Element | null) {
  if (!element) {
    return null;
  }

  if (element instanceof HTMLImageElement) {
    return normalizeIdentityLabel(element.alt);
  }

  if (element instanceof HTMLElement) {
    return (
      normalizeIdentityLabel(element.getAttribute("aria-label")) ??
      normalizeIdentityLabel(element.getAttribute("title")) ??
      normalizeIdentityLabel(element.textContent)
    );
  }

  return normalizeIdentityLabel(element.textContent);
}

function findIdentityMatch(root: HTMLElement): IdentityMatch | null {
  const rootRect = root.getBoundingClientRect();

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(NAME_SELECTORS))) {
    const identity = readElementIdentity(candidate);

    if (identity && isLikelyName(identity)) {
      const rect = candidate.getBoundingClientRect();

      if (rect.width > rootRect.width * 0.92 || rect.height > 72) {
        continue;
      }

      return {
        identity,
        normalizedIdentity: normalizeStoredName(identity),
        host: candidate,
      };
    }
  }

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(NAME_HOST_SELECTOR))) {
    const identity = readElementIdentity(candidate);

    if (identity && isLikelyName(identity)) {
      const rect = candidate.getBoundingClientRect();

      if (rect.width > rootRect.width * 0.92 || rect.height > 72) {
        continue;
      }

      return {
        identity,
        normalizedIdentity: normalizeStoredName(identity),
        host: candidate,
      };
    }
  }

  for (const line of splitTextLines(root.innerText)) {
    const identity = normalizeIdentityLabel(line);

    if (identity && isLikelyName(identity)) {
      return {
        identity,
        normalizedIdentity: normalizeStoredName(identity),
        host: null,
      };
    }
  }

  return null;
}

function extractFallbackIdentity(root: HTMLElement) {
  const interactiveElement = root.querySelector<HTMLElement>(TRIGGER_SELECTOR);
  const href = interactiveElement instanceof HTMLAnchorElement ? interactiveElement.href : null;
  const ariaLabel =
    normalizeIdentityLabel(root.getAttribute("aria-label")) ??
    normalizeIdentityLabel(interactiveElement?.getAttribute("aria-label"));
  const text = normalizeIdentityLabel(root.textContent?.split("\n")[0] ?? null);

  return ariaLabel ?? href ?? text ?? `conversation-${hashString(root.innerText || root.outerHTML)}`;
}

function hasMessagingSignal(root: HTMLElement) {
  const classText = `${root.className} ${root.id}`;

  if (/(msg-|conversation|convo|messaging)/i.test(classText)) {
    return true;
  }

  if (root.closest(MESSAGING_SHELL_SELECTOR)) {
    return true;
  }

  return root.querySelector(TRIGGER_SELECTOR) !== null;
}

function isConversationRoot(root: HTMLElement) {
  if (!isLikelyConversationRow(root)) {
    return false;
  }

  if (root.querySelector(LABEL_ROW_SELECTOR)) {
    return true;
  }

  return hasMessagingSignal(root) || isLikelyMessagingExperience();
}

function findConversationRootFromAvatar(avatar: HTMLImageElement) {
  let current: HTMLElement | null = avatar.parentElement;

  while (current && current !== document.body) {
    if (isLikelyConversationRow(current, avatar)) {
      return current;
    }

    current = current.parentElement;
  }

  return null;
}

function getConversationCandidates() {
  const explicitCandidates = new Set<HTMLElement>();

  for (const root of Array.from(document.querySelectorAll<HTMLElement>(CONVERSATION_ROOT_SELECTOR))) {
    if (isConversationRoot(root)) {
      root.dataset[KNOWN_CONVERSATION_DATASET_KEY] = "true";
      knownConversationRoots.add(root);
      explicitCandidates.add(root);
      continue;
    }

    if (root.dataset[KNOWN_CONVERSATION_DATASET_KEY] === "true") {
      explicitCandidates.add(root);
    }
  }

  for (const root of Array.from(knownConversationRoots)) {
    if (!root.isConnected) {
      knownConversationRoots.delete(root);
      continue;
    }

    if (root.dataset[KNOWN_CONVERSATION_DATASET_KEY] === "true") {
      explicitCandidates.add(root);
    }
  }

  if (explicitCandidates.size > 0) {
    return [...explicitCandidates];
  }

  const fallbackCandidates = new Set<HTMLElement>();

  for (const trigger of Array.from(document.querySelectorAll<HTMLElement>(TRIGGER_SELECTOR))) {
    const root =
      (trigger.closest(CONVERSATION_ROOT_SELECTOR) as HTMLElement | null) ??
      (trigger.closest("li, article, [role='listitem']") as HTMLElement | null);

    if (root && isConversationRoot(root)) {
      root.dataset[KNOWN_CONVERSATION_DATASET_KEY] = "true";
      knownConversationRoots.add(root);
      fallbackCandidates.add(root);
    }
  }

  if (isLikelyMessagingExperience()) {
    for (const avatar of Array.from(document.querySelectorAll<HTMLImageElement>("img"))) {
      if (!isLikelyAvatar(avatar)) {
        continue;
      }

      const root = findConversationRootFromAvatar(avatar);

      if (root) {
        root.dataset[KNOWN_CONVERSATION_DATASET_KEY] = "true";
        knownConversationRoots.add(root);
        fallbackCandidates.add(root);
      }
    }
  }

  return [...fallbackCandidates];
}

function getActiveUserTags(mapping: BadgeMapping, now = new Date()) {
  return mapping.userTags.filter((tag) => isUserTagActive(tag, now));
}

function getFilterTokens(mapping: BadgeMapping, now = new Date()) {
  const tokens = new Map<string, string>();

  for (const tag of getActiveUserTags(mapping, now)) {
    const value = normalizeTagFilterValue(tag.label);

    if (value) {
      tokens.set(value, tag.label);
    }
  }

  if (buildFollowUpBadge(mapping.followUp, now)) {
    tokens.set("follow-up", "Follow up");
  }

  return [...tokens.entries()].map(([value, label]) => ({
    label,
    value,
  }));
}

function mappingMatchesTagFilter(mapping: BadgeMapping | null, activeFilters: string[]) {
  if (activeFilters.length === 0) {
    return true;
  }

  if (!mapping) {
    return false;
  }

  const activeFilterSet = new Set(activeFilters);

  return getFilterTokens(mapping).some((token) => activeFilterSet.has(token.value));
}

function applyConversationFilter(root: HTMLElement, shouldShow: boolean) {
  root.classList.toggle(FILTERED_CONVERSATION_CLASS, !shouldShow);
}

function getTagFilterOptions(catalog: BadgeCatalog) {
  const counts = new Map<string, { count: number; label: string }>();

  for (const mapping of catalog.mappings) {
    for (const token of getFilterTokens(mapping)) {
      const existing = counts.get(token.value);

      if (existing) {
        existing.count += 1;
        continue;
      }

      counts.set(token.value, {
        count: 1,
        label: token.label,
      });
    }
  }

  return [...counts.entries()]
    .map(([value, option]) => ({
      count: option.count,
      label: option.label,
      value,
    }))
    .sort((left, right) => left.label.localeCompare(right.label));
}

function getLabelContainer(root: HTMLElement) {
  return root.querySelector<HTMLElement>(LABEL_ROW_SELECTOR);
}

function getPlacementHost(root: HTMLElement) {
  const selectableHost = root.querySelector<HTMLElement>(PREFERRED_PLACEMENT_HOST_SELECTOR);

  if (selectableHost && isVisible(selectableHost)) {
    return selectableHost;
  }

  return root;
}

function placeConversationContainer(root: HTMLElement, host: HTMLElement | null, container: HTMLElement) {
  const placementHost = getPlacementHost(root);
  const hostRect = host?.getBoundingClientRect() ?? null;
  const placementHostRect = placementHost.getBoundingClientRect();
  const leftOffset = hostRect
    ? Math.max(16, Math.round(hostRect.left - placementHostRect.left))
    : 72;

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(PREFERRED_PLACEMENT_HOST_SELECTOR))) {
    if (candidate !== placementHost) {
      candidate.classList.remove("linkedin-label-card");
      candidate.style.removeProperty("--linkedin-label-left");
    }
  }

  if (root !== placementHost) {
    root.classList.remove("linkedin-label-card");
    root.style.removeProperty("--linkedin-label-left");
  }

  placementHost.classList.add("linkedin-label-card");
  placementHost.style.setProperty("--linkedin-label-left", `${leftOffset}px`);
  container.classList.add("linkedin-label-row--stacked");
  placementHost.prepend(container);
}

function clearConversationSurface(root: HTMLElement) {
  getLabelContainer(root)?.remove();
  root.classList.remove("linkedin-label-card");
  root.style.removeProperty("--linkedin-label-left");

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(PREFERRED_PLACEMENT_HOST_SELECTOR))) {
    candidate.classList.remove("linkedin-label-card");
    candidate.style.removeProperty("--linkedin-label-left");
  }
}

function getDetailsPanelContainer(host: HTMLElement) {
  return host.querySelector<HTMLElement>(PANEL_CARD_SELECTOR);
}

function clearDetailsPanels() {
  for (const panel of Array.from(document.querySelectorAll<HTMLElement>(PANEL_CARD_SELECTOR))) {
    panel.remove();
  }
}

function getTagFilterBar() {
  return document.querySelector<HTMLElement>(FILTER_BAR_SELECTOR);
}

function clearTagFilterBar() {
  getTagFilterBar()?.remove();
}

function getTagFilterPlacement(roots: HTMLElement[]) {
  const firstRoot = roots[0];

  if (!firstRoot) {
    return null;
  }

  const listContainer = firstRoot.closest("ul, ol, [role='list']") as HTMLElement | null;

  if (listContainer?.parentElement) {
    return {
      before: listContainer,
      host: listContainer.parentElement,
    };
  }

  if (firstRoot.parentElement) {
    return {
      before: firstRoot,
      host: firstRoot.parentElement,
    };
  }

  return null;
}

function renderTagFilterBar(
  roots: HTMLElement[],
  options: Array<{ count: number; label: string; value: string }>,
  activeFilters: string[],
) {
  const placement = getTagFilterPlacement(roots);

  if (!placement || (options.length === 0 && activeFilters.length === 0)) {
    clearTagFilterBar();
    return;
  }

  let container = getTagFilterBar();

  if (!container) {
    container = document.createElement("div");
    container.className = "linkedin-label-filter-bar";
    container.dataset.linkedinLabelFilter = "true";
    shieldNativeInteractiveElement(container);
  }

  if (container.parentElement !== placement.host || container.nextElementSibling !== placement.before) {
    placement.host.insertBefore(container, placement.before);
  }

  const signature = JSON.stringify({
    activeFilters,
    options: options.map((option) => ({
      count: option.count,
      label: option.label,
      value: option.value,
    })),
  });

  if (container.dataset.linkedinLabelFilterSignature === signature) {
    return;
  }

  container.dataset.linkedinLabelFilterSignature = signature;

  const header = document.createElement("div");
  header.className = "linkedin-label-filter-bar__label";

  const title = document.createElement("span");
  title.className = "linkedin-label-filter-bar__title";
  title.textContent = "Tag filter";
  header.append(title);

  if (activeFilters.length > 0) {
    const clearButton = document.createElement("button");
    clearButton.className = "linkedin-label-filter-bar__clear";
    clearButton.textContent = "Clear";
    clearButton.type = "button";
    shieldInteractiveElement(clearButton);
    clearButton.addEventListener("click", (event) => {
      stopInteraction(event);
      void setActiveMessageTagFilters([]);
    });
    header.append(clearButton);
  }

  const optionList = document.createElement("div");
  optionList.className = "linkedin-label-filter-bar__options";

  for (const option of options) {
    const optionLabel = document.createElement("label");
    optionLabel.className = "linkedin-label-filter-bar__option";
    shieldNativeInteractiveElement(optionLabel);

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = activeFilters.includes(option.value);
    checkbox.setAttribute("aria-label", `Filter messages by tag ${option.label}`);
    shieldNativeInteractiveElement(checkbox);
    checkbox.addEventListener("change", (event) => {
      const input = event.currentTarget;

      if (!(input instanceof HTMLInputElement)) {
        return;
      }

      const nextFilters = new Set(activeMessageTagFilters);

      if (input.checked) {
        nextFilters.add(option.value);
      } else {
        nextFilters.delete(option.value);
      }

      void setActiveMessageTagFilters([...nextFilters]);
    });

    const optionText = document.createElement("span");
    optionText.textContent = option.label;

    const count = document.createElement("span");
    count.className = "linkedin-label-filter-bar__count";
    count.textContent = String(option.count);

    optionLabel.append(checkbox, optionText, count);
    optionList.append(optionLabel);
  }

  if (optionList.childElementCount === 0) {
    const emptyState = document.createElement("span");
    emptyState.className = "linkedin-label-filter-bar__meta";
    emptyState.textContent = "No active tags available yet.";
    optionList.append(emptyState);
  }

  const meta = document.createElement("p");
  meta.className = "linkedin-label-filter-bar__meta";

  if (activeFilters.length > 0) {
    meta.textContent = `Showing conversations matching any of ${activeFilters.length} selected tag(s).`;
  } else {
    meta.textContent = "Select one or more tags to filter the list.";
  }

  container.replaceChildren(header, optionList, meta);
}

function getResolvedActiveTagFilters(
  options: Array<{ count: number; label: string; value: string }>,
  activeFilters: string[],
) {
  const availableValues = new Set(options.map((option) => option.value));
  return activeFilters.filter((value) => availableValues.has(value));
}

function isUserTagActive(tag: UserTag, now = new Date()) {
  if (tag.kind !== "temporary" || !tag.expiresAt) {
    return true;
  }

  return new Date(tag.expiresAt).getTime() > now.getTime();
}

function buildUserTagBadge(tag: UserTag): Badge {
  const toneOptions: readonly Badge["tone"][] = ["neutral", "positive", "warm"];
  const tone = tag.kind === "temporary" ? "warm" : toneOptions[hashString(tag.label) % 3] ?? "neutral";

  return {
    id: `user-tag-${tag.id}`,
    label: tag.label,
    tone,
  } satisfies Badge;
}

function buildFollowUpBadge(followUp: FollowUp | null, now = new Date()) {
  if (!followUp) {
    return null;
  }

  const dueAt = new Date(followUp.dueAt);
  const dueAtMs = dueAt.getTime();

  if (Number.isNaN(dueAtMs)) {
    return null;
  }

  const remindAtMs = dueAtMs - Math.max(0, followUp.remindLeadDays) * DAY_IN_MS;
  const nowMs = now.getTime();

  if (nowMs < remindAtMs) {
    return null;
  }

  if (nowMs >= dueAtMs) {
    return {
      id: "follow-up-due",
      label: "⌛ Follow Up",
      tone: "critical",
    } satisfies Badge;
  }

  const daysLeft = Math.max(1, Math.ceil((dueAtMs - nowMs) / DAY_IN_MS));

  return {
    id: "follow-up-soon",
    label: `⌛ ${daysLeft}d`,
    tone: "warm",
  } satisfies Badge;
}

function describeFollowUpSchedule(followUp: FollowUp) {
  return `Follow-up due ${new Date(followUp.dueAt).toLocaleDateString()} and showing ${followUp.remindLeadDays} day(s) early.`;
}

function buildRenderableChips(mapping: BadgeMapping, now = new Date()) {
  const chips: RenderableChip[] = mapping.badges.map((badge) => ({
    badge,
    key: `badge:${badge.id}`,
    note: null,
    removeMutation: null,
  }));

  for (const tag of mapping.userTags) {
    if (!isUserTagActive(tag, now)) {
      continue;
    }

    chips.push({
      badge: buildUserTagBadge(tag),
      key: `tag:${tag.id}`,
      note:
        tag.kind === "temporary" && tag.expiresAt
          ? `until ${new Date(tag.expiresAt).toLocaleDateString()}`
          : null,
      removeMutation: {
        type: "delete-tag",
        mappingId: mapping.id,
        tagId: tag.id,
      },
    });
  }

  const followUpBadge = buildFollowUpBadge(mapping.followUp, now);

  if (followUpBadge) {
    chips.push({
      badge: followUpBadge,
      key: "follow-up",
      note: null,
      removeMutation: {
        type: "clear-follow-up",
        mappingId: mapping.id,
      },
    });
  }

  return chips;
}

function buildSurfaceSignature(mapping: BadgeMapping) {
  const now = new Date();
  const chips = buildRenderableChips(mapping, now);

  return JSON.stringify({
    id: mapping.id,
    chips: chips.map((chip) => ({
      key: chip.key,
      label: chip.badge.label,
      tone: chip.badge.tone,
      note: chip.note,
      removable: Boolean(chip.removeMutation),
    })),
    followUpSummary: mapping.followUp ? describeFollowUpSchedule(mapping.followUp) : null,
  });
}

function buildSurfaceSignatureForContext(mapping: BadgeMapping | null, context: ActionContext) {
  if (mapping) {
    return buildSurfaceSignature(mapping);
  }

  return JSON.stringify({
    id: context.surfaceKey,
    chips: [],
    followUpSummary: null,
  });
}

function stopInteraction(event: Event) {
  event.preventDefault();
  event.stopPropagation();
}

function stopPropagationOnly(event: Event) {
  event.stopPropagation();
}

function shieldInteractiveElement(element: HTMLElement) {
  for (const eventName of ["pointerdown", "mousedown", "mouseup"]) {
    element.addEventListener(eventName, stopInteraction);
  }
}

function shieldNativeInteractiveElement(element: HTMLElement) {
  for (const eventName of ["pointerdown", "mousedown", "mouseup", "click", "keydown", "change"]) {
    element.addEventListener(eventName, stopPropagationOnly);
  }
}

function closeActiveMenu() {
  if (!activeMenuContainer) {
    activeMenuPopover?.remove();
    activeMenuPopover = null;
    return;
  }

  activeMenuContainer.classList.remove("linkedin-label-actions--open");
  activeMenuContainer = null;
  activeMenuPopover?.remove();
  activeMenuPopover = null;
}

function closeActiveModal() {
  activeModal?.remove();
  activeModal = null;
}

async function ensureMappingId(context: ActionContext) {
  if (context.mappingId) {
    return context.mappingId;
  }

  const mapping = await ensureBadgeMapping({
    linkedinUrl: context.linkedinUrl,
    name: context.name,
  });

  return mapping.id;
}

function openFormModal({
  fields,
  onSubmit,
  submitLabel,
  title,
}: {
  fields: ModalField[];
  onSubmit: (values: Record<string, string>) => Promise<void>;
  submitLabel: string;
  title: string;
}) {
  closeActiveModal();

  const overlay = document.createElement("div");
  overlay.className = "linkedin-label-modal-backdrop";

  const dialog = document.createElement("div");
  dialog.className = "linkedin-label-modal";

  const heading = document.createElement("h3");
  heading.className = "linkedin-label-modal__title";
  heading.textContent = title;

  const error = document.createElement("p");
  error.className = "linkedin-label-modal__error";

  const form = document.createElement("form");
  form.className = "linkedin-label-modal__form";

  for (const field of fields) {
    const row = document.createElement("label");
    row.className = "linkedin-label-modal__field";
    row.textContent = field.label;

    const input = document.createElement("input");
    input.name = field.name;
    input.placeholder = field.placeholder ?? "";
    input.required = field.required ?? true;
    input.type = field.type;

    if (field.defaultValue !== undefined) {
      input.value = field.defaultValue;
    }

    if (field.min !== undefined && field.type === "number") {
      input.min = String(field.min);
      input.step = "1";
    }

    row.append(input);
    form.append(row);
  }

  const actions = document.createElement("div");
  actions.className = "linkedin-label-modal__actions";

  const cancelButton = document.createElement("button");
  cancelButton.className = "linkedin-label-modal__button linkedin-label-modal__button--secondary";
  cancelButton.textContent = "Cancel";
  cancelButton.type = "button";
  cancelButton.addEventListener("click", () => {
    closeActiveModal();
  });

  const submitButton = document.createElement("button");
  submitButton.className = "linkedin-label-modal__button linkedin-label-modal__button--primary";
  submitButton.textContent = submitLabel;
  submitButton.type = "submit";

  actions.append(cancelButton, submitButton);
  form.append(actions);
  dialog.append(heading, error, form);
  overlay.append(dialog);

  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) {
      closeActiveModal();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    submitButton.disabled = true;
    cancelButton.disabled = true;

    try {
      const formData = new FormData(form);
      const values = Object.fromEntries(
        fields.map((field) => [field.name, String(formData.get(field.name) ?? "")]),
      ) as Record<string, string>;
      await onSubmit(values);
      closeActiveModal();
    } catch (submissionError) {
      error.textContent =
        submissionError instanceof Error ? submissionError.message : "Unable to save changes.";
      submitButton.disabled = false;
      cancelButton.disabled = false;
    }
  });

  document.body.append(overlay);
  activeModal = overlay;

  const firstInput = form.querySelector<HTMLInputElement>("input");
  firstInput?.focus();
}

function openAddTagModal(context: ActionContext) {
  openFormModal({
    title: "Add tag",
    submitLabel: "Save tag",
    fields: [
      {
        label: "Tag",
        name: "label",
        placeholder: "Warm intro",
        type: "text",
      },
    ],
    onSubmit: async (values) => {
      const label = normalizeWhitespace(values.label ?? "");

      if (!label) {
        throw new Error("Enter a tag label.");
      }

      const mappingId = await ensureMappingId(context);
      await mutateBadgeMapping({
        type: "add-tag",
        mappingId,
        label,
      });
    },
  });
}

function openAddTemporaryTagModal(context: ActionContext) {
  openFormModal({
    title: "Add temporary tag",
    submitLabel: "Save temporary tag",
    fields: [
      {
        label: "Tag",
        name: "label",
        placeholder: "Hiring soon",
        type: "text",
      },
      {
        defaultValue: "7",
        label: "Days to keep it",
        min: 1,
        name: "days",
        type: "number",
      },
    ],
    onSubmit: async (values) => {
      const label = normalizeWhitespace(values.label ?? "");
      const days = Number.parseInt(values.days ?? "", 10);

      if (!label) {
        throw new Error("Enter a temporary tag label.");
      }

      if (!Number.isInteger(days) || days <= 0) {
        throw new Error("Temporary tags need a whole number of days.");
      }

      const mappingId = await ensureMappingId(context);
      await mutateBadgeMapping({
        type: "add-temporary-tag",
        mappingId,
        label,
        days,
      });
    },
  });
}

function openFollowUpModal(context: ActionContext) {
  openFormModal({
    title: "Add follow-up",
    submitLabel: "Save follow-up",
    fields: [
      {
        defaultValue: "7",
        label: "In how many days",
        min: 1,
        name: "dueInDays",
        type: "number",
      },
      {
        defaultValue: "2",
        label: "Show how many days early",
        min: 0,
        name: "remindLeadDays",
        type: "number",
      },
    ],
    onSubmit: async (values) => {
      const dueInDays = Number.parseInt(values.dueInDays ?? "", 10);
      const remindLeadDays = Number.parseInt(values.remindLeadDays ?? "", 10);

      if (!Number.isInteger(dueInDays) || dueInDays <= 0) {
        throw new Error("Follow-up days must be a whole number greater than zero.");
      }

      if (!Number.isInteger(remindLeadDays) || remindLeadDays < 0) {
        throw new Error("Early reminder days must be zero or more.");
      }

      if (remindLeadDays > dueInDays) {
        throw new Error("Early reminder days cannot exceed the follow-up days.");
      }

      const mappingId = await ensureMappingId(context);
      await mutateBadgeMapping({
        type: "set-follow-up",
        mappingId,
        dueInDays,
        remindLeadDays,
      });
    },
  });
}

function positionMenuPopover(menu: HTMLElement, anchor: HTMLElement) {
  const anchorRect = anchor.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const viewportPadding = 8;
  let left = anchorRect.right - menuRect.width;
  let top = anchorRect.bottom + 6;

  if (left < viewportPadding) {
    left = viewportPadding;
  }

  if (left + menuRect.width > window.innerWidth - viewportPadding) {
    left = Math.max(viewportPadding, window.innerWidth - viewportPadding - menuRect.width);
  }

  if (top + menuRect.height > window.innerHeight - viewportPadding) {
    top = Math.max(viewportPadding, anchorRect.top - menuRect.height - 6);
  }

  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
}

function buildActionMenuPopover(context: ActionContext, anchorButton: HTMLElement) {
  const menu = document.createElement("div");
  menu.className = "linkedin-label-actions__menu";
  shieldInteractiveElement(menu);

  const createMenuItem = (label: string, onClick: () => void) => {
    const item = document.createElement("button");
    item.className = "linkedin-label-actions__item";
    item.textContent = label;
    item.type = "button";
    shieldInteractiveElement(item);
    item.addEventListener("click", (event) => {
      stopInteraction(event);
      closeActiveMenu();
      onClick();
    });
    return item;
  };

  menu.append(
    createMenuItem("Add tag", () => {
      openAddTagModal(context);
    }),
    createMenuItem("Add follow up", () => {
      openFollowUpModal(context);
    }),
    createMenuItem("Add temporary tag", () => {
      openAddTemporaryTagModal(context);
    }),
  );

  document.body.append(menu);
  positionMenuPopover(menu, anchorButton);
  return menu;
}

function createActionButtonIcon() {
  const namespace = "http://www.w3.org/2000/svg";
  const icon = document.createElementNS(namespace, "svg");
  icon.setAttribute("viewBox", "0 0 16 16");
  icon.setAttribute("aria-hidden", "true");
  icon.setAttribute("focusable", "false");

  const vertical = document.createElementNS(namespace, "path");
  vertical.setAttribute("d", "M8 3.5v9");

  const horizontal = document.createElementNS(namespace, "path");
  horizontal.setAttribute("d", "M3.5 8h9");

  icon.append(vertical, horizontal);
  return icon;
}

function buildActionMenu(context: ActionContext) {
  const wrapper = document.createElement("div");
  wrapper.className = "linkedin-label-actions";
  shieldInteractiveElement(wrapper);

  const button = document.createElement("button");
  button.className = "linkedin-label-actions__button";
  button.setAttribute("aria-label", "Actions");
  button.title = "Actions";
  button.type = "button";
  button.append(createActionButtonIcon());
  shieldInteractiveElement(button);

  button.addEventListener("click", (event) => {
    stopInteraction(event);

    if (activeMenuContainer === wrapper) {
      closeActiveMenu();
      return;
    }

    closeActiveMenu();
    wrapper.classList.add("linkedin-label-actions--open");
    activeMenuContainer = wrapper;
    activeMenuPopover = buildActionMenuPopover(context, button);
  });

  wrapper.append(button);
  return wrapper;
}

function createChipElement(chip: RenderableChip) {
  const element = document.createElement("span");
  element.className = `linkedin-label-chip linkedin-label-chip--${chip.badge.tone}`;

  const label = document.createElement("span");
  label.textContent = chip.badge.label;
  element.append(label);

  if (chip.note) {
    const note = document.createElement("span");
    note.className = "linkedin-label-chip__note";
    note.textContent = chip.note;
    element.append(note);
  }

  if (chip.removeMutation) {
    element.classList.add("linkedin-label-chip--removable");

    const dismissButton = document.createElement("button");
    dismissButton.className = "linkedin-label-chip__dismiss";
    dismissButton.textContent = "x";
    dismissButton.type = "button";
    shieldInteractiveElement(dismissButton);
    dismissButton.addEventListener("click", async (event) => {
      stopInteraction(event);
      dismissButton.disabled = true;

      try {
        await mutateBadgeMapping(chip.removeMutation as BadgeMutation);
      } catch (mutationError) {
        dismissButton.disabled = false;
        window.alert(
          mutationError instanceof Error ? mutationError.message : "Unable to update that tag.",
        );
      }
    });

    element.append(dismissButton);
  }

  return element;
}

function renderConversationSurface(
  root: HTMLElement,
  host: HTMLElement | null,
  mapping: BadgeMapping | null,
  context: ActionContext,
) {
  const signature = buildSurfaceSignatureForContext(mapping, context);
  let container = getLabelContainer(root);

  if (!container) {
    container = document.createElement("div");
    container.className = "linkedin-label-row";
    container.dataset.linkedinLabelRow = "true";
  }

  placeConversationContainer(root, host, container);

  if (container.dataset.linkedinLabelSignature === signature) {
    return;
  }

  container.dataset.linkedinLabelSignature = signature;

  const chipGroup = document.createElement("div");
  chipGroup.className = "linkedin-label-chip-group";

  if (mapping) {
    for (const chip of buildRenderableChips(mapping)) {
      chipGroup.append(createChipElement(chip));
    }
  }

  const actionMenu = buildActionMenu({
    ...context,
    mappingId: mapping?.id ?? context.mappingId,
  });

  if (chipGroup.childElementCount > 0) {
    container.replaceChildren(chipGroup, actionMenu);
    return;
  }

  container.replaceChildren(actionMenu);
}

function getDetailsPanelHost() {
  let best: { element: HTMLElement; score: number } | null = null;

  for (const candidate of Array.from(document.querySelectorAll<HTMLElement>(DETAILS_PANEL_SELECTOR))) {
    if (!isVisible(candidate) || candidate.matches(PANEL_CARD_SELECTOR)) {
      continue;
    }

    if (candidate.closest(CONVERSATION_ROOT_SELECTOR)) {
      continue;
    }

    const rect = candidate.getBoundingClientRect();

    if (rect.width < 220 || rect.width > 520 || rect.height < 180 || rect.left < window.innerWidth * 0.52) {
      continue;
    }

    const hasProfileLink = candidate.querySelector(PROFILE_LINK_SELECTOR) !== null;
    const identity = findIdentityMatch(candidate);

    if (!hasProfileLink && !identity) {
      continue;
    }

    const score = (hasProfileLink ? 200 : 0) + rect.width + rect.height - rect.left;

    if (!best || score > best.score) {
      best = { element: candidate, score };
    }
  }

  return best?.element ?? null;
}

function renderDetailsPanel(host: HTMLElement, mapping: BadgeMapping | null, context: ActionContext) {
  const signature = buildSurfaceSignatureForContext(mapping, context);
  let container = getDetailsPanelContainer(host);

  if (!container) {
    container = document.createElement("section");
    container.className = "linkedin-label-panel";
    container.dataset.linkedinLabelPanel = "true";
    host.prepend(container);
  }

  if (container.dataset.linkedinLabelSignature === signature) {
    return;
  }

  container.dataset.linkedinLabelSignature = signature;

  const header = document.createElement("div");
  header.className = "linkedin-label-panel__header";

  const titleBlock = document.createElement("div");

  const eyebrow = document.createElement("p");
  eyebrow.className = "linkedin-label-panel__eyebrow";
  eyebrow.textContent = "LinkedIn Label";

  const title = document.createElement("h3");
  title.className = "linkedin-label-panel__title";
  title.textContent = mapping?.name ?? context.name ?? context.linkedinUrl ?? "Conversation";

  titleBlock.append(eyebrow, title);
  header.append(
    titleBlock,
    buildActionMenu({
      ...context,
      mappingId: mapping?.id ?? context.mappingId,
    }),
  );

  const chipGroup = document.createElement("div");
  chipGroup.className = "linkedin-label-chip-group linkedin-label-chip-group--panel";

  if (mapping) {
    for (const chip of buildRenderableChips(mapping)) {
      chipGroup.append(createChipElement(chip));
    }
  }

  const meta = document.createElement("div");
  meta.className = "linkedin-label-panel__meta";
  meta.textContent = mapping?.followUp
    ? describeFollowUpSchedule(mapping.followUp)
    : "Use the action menu to add local tags or a follow-up reminder for this conversation.";

  container.replaceChildren(header, chipGroup, meta);
}

function syncDetailsPanel(catalog: BadgeCatalog) {
  const host = getDetailsPanelHost();

  if (!host) {
    clearDetailsPanels();
    return;
  }

  const identityMatch = findIdentityMatch(host);
  const normalizedIdentity =
    identityMatch?.normalizedIdentity ?? normalizeStoredName(extractFallbackIdentity(host));
  const linkedinUrl = extractLinkedInUrl(host, identityMatch?.host ?? null);
  const mapping = findMatchingMapping(catalog, linkedinUrl, normalizedIdentity);
  const context: ActionContext = {
    linkedinUrl,
    mappingId: mapping?.id ?? null,
    name: identityMatch?.identity ?? null,
    surfaceKey: linkedinUrl ?? normalizedIdentity ?? "details-panel",
  };

  if (!mapping && !context.name && !context.linkedinUrl) {
    clearDetailsPanels();
    return;
  }

  renderDetailsPanel(host, mapping, context);

  for (const panel of Array.from(document.querySelectorAll<HTMLElement>(PANEL_CARD_SELECTOR))) {
    if (panel.parentElement !== host) {
      panel.remove();
    }
  }
}

async function syncLabels() {
  syncInFlight = true;
  const shouldForceCatalogRefresh = forceCatalogRefresh;
  forceCatalogRefresh = false;

  try {
    await ensureMessageTagFilterLoaded();
    const catalog = await getBadgeCatalog(shouldForceCatalogRefresh);
    const roots = getConversationCandidates();
    const tagFilterOptions = catalog.authorized ? getTagFilterOptions(catalog) : [];
    const resolvedActiveTagFilters = catalog.authorized
      ? getResolvedActiveTagFilters(tagFilterOptions, activeMessageTagFilters)
      : [];

    if (!areTagFilterValuesEqual(resolvedActiveTagFilters, activeMessageTagFilters)) {
      void setActiveMessageTagFilters(resolvedActiveTagFilters);
    }

    renderTagFilterBar(roots, tagFilterOptions, resolvedActiveTagFilters);
    const effectiveTagFilters = resolvedActiveTagFilters;

    for (const root of roots) {
      const identityMatch = findIdentityMatch(root);
      const normalizedIdentity =
        identityMatch?.normalizedIdentity ?? normalizeStoredName(extractFallbackIdentity(root));
      const linkedinUrl = extractLinkedInUrl(root, identityMatch?.host ?? null);
      const mapping = catalog.authorized
        ? findMatchingMapping(catalog, linkedinUrl, normalizedIdentity)
        : null;
      const context: ActionContext = {
        linkedinUrl,
        mappingId: mapping?.id ?? null,
        name: identityMatch?.identity ?? null,
        surfaceKey: linkedinUrl ?? normalizedIdentity ?? extractFallbackIdentity(root),
      };

      if (mapping || context.name || context.linkedinUrl) {
        renderConversationSurface(root, identityMatch?.host ?? null, mapping, context);
        applyConversationFilter(root, mappingMatchesTagFilter(mapping, effectiveTagFilters));
        continue;
      }

      clearConversationSurface(root);
      applyConversationFilter(root, effectiveTagFilters.length === 0);
    }

    syncDetailsPanel(catalog);
  } finally {
    syncInFlight = false;

    if (rerunRequested) {
      rerunRequested = false;
      scheduleSync(forceCatalogRefresh);
    }
  }
}

function scheduleSync(shouldForceCatalogRefresh = false) {
  forceCatalogRefresh = forceCatalogRefresh || shouldForceCatalogRefresh;

  if (syncScheduled || syncInFlight) {
    rerunRequested = true;
    return;
  }

  syncScheduled = true;
  requestAnimationFrame(() => {
    syncScheduled = false;
    void syncLabels();
  });
}

const observer = new MutationObserver(() => {
  scheduleSync();
});

if (document.body) {
  observer.observe(document.body, { childList: true, subtree: true });
}

document.addEventListener(
  "click",
  (event) => {
    const target = event.target;

    if (!(target instanceof Node)) {
      closeActiveMenu();
      return;
    }

    if (activeMenuContainer && !activeMenuContainer.contains(target)) {
      closeActiveMenu();
    }
  },
  true,
);

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeActiveMenu();
    closeActiveModal();
  }
});

window.addEventListener("resize", () => {
  closeActiveMenu();
});

document.addEventListener(
  "scroll",
  () => {
    closeActiveMenu();
  },
  true,
);

window.setInterval(() => {
  scheduleSync();
}, 60_000);

browser.storage.onChanged.addListener((changes) => {
  if (changes.badgeMappings || changes.mappingVersion) {
    badgeCatalogCache = null;
    badgeCatalogFetchedAt = 0;
    scheduleSync(true);
  }

  if (MESSAGE_TAG_FILTER_STORAGE_KEY in changes) {
    activeMessageTagFilters = normalizeTagFilterValues(changes[MESSAGE_TAG_FILTER_STORAGE_KEY]?.newValue);
    messageTagFilterLoaded = true;
    scheduleSync();
  }
});

window.addEventListener("load", () => {
  scheduleSync();
});

scheduleSync();
