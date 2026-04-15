export {};

type BadgeTone = "critical" | "warm" | "positive" | "neutral";

type Badge = {
  id: string;
  label: string;
  tone: BadgeTone;
};

type IdentityMatch = {
  identity: string;
  host: HTMLElement | null;
};
const LABEL_ROW_SELECTOR = '[data-linkedin-label-row="true"]';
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
const TRIGGER_SELECTOR = [
  'a[href*="/messaging"]',
  'button[aria-label*="message" i]',
  'button[aria-label*="conversation" i]',
].join(",");
const NAME_HOST_SELECTOR = ["h3", "h4", "strong", "span", "div", "p", "img[alt]"].join(",");
const PREFERRED_PLACEMENT_HOST_SELECTOR = ".msg-conversation-card__content--selectable";
const PREVIEW_SELECTORS = [
  ".msg-conversation-listitem__message-snippet",
  ".msg-overlay-list-bubble__message-snippet",
  ".msg-conversation-card__message-snippet",
  ".artdeco-entity-lockup__caption",
  ".artdeco-entity-lockup__subtitle",
  "p",
].join(",");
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
  "h3",
  "h4",
  "img[alt]",
].join(",");
const BADGE_POOL: readonly Badge[] = [
  { id: "follow-up", label: "Follow Up", tone: "neutral" },
  { id: "interested", label: "Interested", tone: "warm" },
  { id: "important", label: "Important", tone: "critical" },
  { id: "warm", label: "Warm", tone: "positive" },
  { id: "priority", label: "Priority", tone: "neutral" },
  { id: "pipeline", label: "Pipeline", tone: "positive" },
  { id: "nudge", label: "Needs Nudge", tone: "critical" },
] as const;

let syncScheduled = false;

function normalizeWhitespace(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeName(value: string | null | undefined) {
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

// Replace this mock selector with DB-backed label data once the API contract is ready.
function getMockBadges(identity: string): Badge[] {
  const seed = hashString(identity.toLowerCase());
  const targetCount = 2;
  const selected: Badge[] = [];
  const seen = new Set<number>();
  let cursor = seed || 17;

  while (selected.length < targetCount) {
    const index = cursor % BADGE_POOL.length;

    if (!seen.has(index)) {
      seen.add(index);
      selected.push({ ...BADGE_POOL[index] });
    }

    cursor = ((cursor >>> 1) + 11) >>> 0;
  }

  return selected;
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

  const alt = normalizeName(image.alt);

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
    /^(Messaging|Focused|Other|Jobs|Unread|Search messages|Sponsored|You|TrustD)$/i.test(value)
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

function isRowLikeLayout(element: HTMLElement) {
  const styles = window.getComputedStyle(element);

  if (styles.display === "grid") {
    return true;
  }

  return styles.display === "flex" && styles.flexDirection.startsWith("row");
}

function isPreviewText(value: string) {
  if (!value) {
    return false;
  }

  if (isLikelyName(normalizeName(value))) {
    return false;
  }

  return value.length >= 3;
}

function readElementIdentity(element: Element | null) {
  if (!element) {
    return null;
  }

  if (element instanceof HTMLImageElement) {
    return normalizeName(element.alt);
  }

  if (element instanceof HTMLElement) {
    return (
      normalizeName(element.getAttribute("aria-label")) ??
      normalizeName(element.getAttribute("title")) ??
      normalizeName(element.textContent)
    );
  }

  return normalizeName(element.textContent);
}

function findIdentityMatch(root: HTMLElement): IdentityMatch | null {
  const rootRect = root.getBoundingClientRect();

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(NAME_SELECTORS))) {
    const identity = readElementIdentity(candidate);

    if (identity && isLikelyName(identity)) {
      const rect = candidate.getBoundingClientRect();

      if (rect.width > rootRect.width * 0.92 || rect.height > 64) {
        continue;
      }

      return {
        identity,
        host: candidate instanceof HTMLElement ? candidate : null,
      };
    }
  }

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(NAME_HOST_SELECTOR))) {
    const identity = readElementIdentity(candidate);

    if (identity && isLikelyName(identity)) {
      const rect = candidate.getBoundingClientRect();

      if (rect.width > rootRect.width * 0.92 || rect.height > 64) {
        continue;
      }

      return {
        identity,
        host: candidate instanceof HTMLElement ? candidate : null,
      };
    }
  }

  for (const line of splitTextLines(root.innerText)) {
    const identity = normalizeName(line);

    if (identity && isLikelyName(identity)) {
      return {
        identity,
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
    normalizeName(root.getAttribute("aria-label")) ??
    normalizeName(interactiveElement?.getAttribute("aria-label"));
  const text = normalizeName(root.textContent?.split("\n")[0] ?? null);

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
        fallbackCandidates.add(root);
      }
    }
  }

  return [...fallbackCandidates];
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

function findPreviewHost(root: HTMLElement, host: HTMLElement | null) {
  const rootRect = root.getBoundingClientRect();
  const hostRect = host?.getBoundingClientRect() ?? null;
  let fallback: { candidate: HTMLElement; score: number } | null = null;

  if (host) {
    let current: HTMLElement | null = host;

    while (current && current !== root) {
      let sibling = current.nextElementSibling;

      while (sibling) {
        if (sibling instanceof HTMLElement && isVisible(sibling)) {
          const siblingText = normalizeWhitespace(sibling.innerText || sibling.textContent || "");
          const siblingRect = sibling.getBoundingClientRect();

          if (
            isPreviewText(siblingText) &&
            siblingRect.width >= 40 &&
            siblingRect.width <= rootRect.width * 0.82
          ) {
            return sibling;
          }

          for (const nested of Array.from(sibling.querySelectorAll<HTMLElement>("span, div, p"))) {
            if (!isVisible(nested)) {
              continue;
            }

            const nestedText = normalizeWhitespace(nested.innerText || nested.textContent || "");
            const nestedRect = nested.getBoundingClientRect();

            if (
              isPreviewText(nestedText) &&
              nestedRect.width >= 40 &&
              nestedRect.width <= rootRect.width * 0.82
            ) {
              return nested;
            }
          }
        }

        sibling = sibling.nextElementSibling;
      }

      current = current.parentElement;
    }
  }

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>(PREVIEW_SELECTORS))) {
    if (candidate === host || !isVisible(candidate)) {
      continue;
    }

    const text = normalizeWhitespace(candidate.innerText || candidate.textContent || "");

    if (!isPreviewText(text)) {
      continue;
    }

    const rect = candidate.getBoundingClientRect();

    if (rect.width < 60 || rect.width > rootRect.width * 0.82) {
      continue;
    }

    let score = rect.top;

    if (hostRect) {
      if (rect.top + 2 < hostRect.bottom) {
        continue;
      }

      if (Math.abs(rect.left - hostRect.left) > 28) {
        continue;
      }

      score = (rect.top - hostRect.bottom) + Math.abs(rect.left - hostRect.left);
    }

    if (!fallback || score < fallback.score) {
      fallback = { candidate, score };
    }
  }

  if (fallback) {
    return fallback.candidate;
  }

  if (!hostRect) {
    return null;
  }

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>("span, div, p"))) {
    if (candidate === host || !isVisible(candidate)) {
      continue;
    }

    const text = normalizeWhitespace(candidate.innerText || candidate.textContent || "");

    if (!isPreviewText(text)) {
      continue;
    }

    const rect = candidate.getBoundingClientRect();

    if (rect.height > 48 || rect.width < 40 || rect.width > rootRect.width * 0.82) {
      continue;
    }

    if (rect.top + 2 < hostRect.bottom) {
      continue;
    }

    if (Math.abs(rect.left - hostRect.left) > 28) {
      continue;
    }

    const score = (rect.top - hostRect.bottom) + Math.abs(rect.left - hostRect.left);

    if (!fallback || score < fallback.score) {
      fallback = { candidate, score };
    }
  }

  if (fallback) {
    return fallback.candidate;
  }

  return null;
}

function findDividerHost(root: HTMLElement) {
  const rootRect = root.getBoundingClientRect();
  let best: { element: HTMLElement; score: number } | null = null;

  for (const candidate of Array.from(root.querySelectorAll<HTMLElement>("hr, div, span"))) {
    if (!isVisible(candidate) || candidate.querySelector(LABEL_ROW_SELECTOR)) {
      continue;
    }

    const rect = candidate.getBoundingClientRect();

    if (rect.height > 4 || rect.width < rootRect.width * 0.35) {
      continue;
    }

    const score = (rootRect.bottom - rect.bottom) + Math.abs(rect.left - rootRect.left);

    if (!best || score < best.score) {
      best = { element: candidate, score };
    }
  }

  return best?.element ?? null;
}

function findBadgeHost(root: HTMLElement, host: HTMLElement | null) {
  if (host) {
    const rootRect = root.getBoundingClientRect();
    let current: HTMLElement | null = host;
    let fallback: HTMLElement | null = null;

    while (current && current !== root) {
      const parentElement: HTMLElement | null = current.parentElement;

      if (!parentElement || parentElement === root) {
        break;
      }

      const textLines = splitTextLines(parentElement.innerText);
      const rect = parentElement.getBoundingClientRect();
      const leftInset = rect.left - rootRect.left;
      const widthRatio = rect.width / rootRect.width;

      if (leftInset >= 40 && widthRatio <= 0.82) {
        fallback = parentElement;
      }

      if (textLines.length >= 2 && !isRowLikeLayout(parentElement) && leftInset >= 40 && widthRatio <= 0.82) {
        return parentElement;
      }

      current = parentElement;
    }

    if (fallback) {
      return fallback;
    }
  }

  return root;
}

function findTextGroupHost(
  root: HTMLElement,
  host: HTMLElement | null,
  previewHost: HTMLElement | null,
) {
  const rootRect = root.getBoundingClientRect();

  if (host && previewHost) {
    const hostAncestors = new Set<HTMLElement>();
    let current: HTMLElement | null = host;

    while (current && current !== root) {
      hostAncestors.add(current);
      current = current.parentElement;
    }

    current = previewHost;

    while (current && current !== root) {
      if (hostAncestors.has(current)) {
        const rect = current.getBoundingClientRect();
        const leftInset = rect.left - rootRect.left;
        const widthRatio = rect.width / rootRect.width;

        if (!isRowLikeLayout(current) && leftInset >= 40 && widthRatio <= 0.82) {
          return current;
        }
      }

      current = current.parentElement;
    }
  }

  return findBadgeHost(root, host);
}

function findTopLevelChildWithin(hostContainer: HTMLElement, host: HTMLElement) {
  let current: HTMLElement = host;

  while (current.parentElement && current.parentElement !== hostContainer) {
    current = current.parentElement;
  }

  return current;
}

function placeContainer(root: HTMLElement, host: HTMLElement | null, container: HTMLElement) {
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
  container.classList.remove("linkedin-label-row--inline");
  container.classList.add("linkedin-label-row--stacked");
  container.style.marginLeft = "";
  placementHost.prepend(container);
}

function renderBadges(root: HTMLElement, host: HTMLElement | null, badges: Badge[]) {
  const signature = badges.map((badge) => badge.id).join("|");
  let container = getLabelContainer(root);

  if (!container) {
    container = document.createElement("div");
    container.className = "linkedin-label-row";
    container.dataset.linkedinLabelRow = "true";
  }

  placeContainer(root, host, container);

  if (container.dataset.linkedinLabelSignature === signature) {
    return;
  }

  container.dataset.linkedinLabelSignature = signature;
  container.replaceChildren(
    ...badges.map((badge) => {
      const chip = document.createElement("span");
      chip.className = `linkedin-label-chip linkedin-label-chip--${badge.tone}`;
      chip.textContent = badge.label;
      return chip;
    }),
  );
}

function syncLabels() {
  syncScheduled = false;

  for (const root of getConversationCandidates()) {
    const identityMatch = findIdentityMatch(root);
    const identity = identityMatch?.identity ?? extractFallbackIdentity(root);
    const badges = getMockBadges(identity);

    renderBadges(root, identityMatch?.host ?? null, badges);
  }
}

function scheduleSync() {
  if (syncScheduled) {
    return;
  }

  syncScheduled = true;
  requestAnimationFrame(syncLabels);
}

const observer = new MutationObserver(() => {
  scheduleSync();
});

if (document.body) {
  observer.observe(document.body, { childList: true, subtree: true });
}

window.addEventListener("load", () => {
  scheduleSync();
});

scheduleSync();
