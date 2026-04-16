import { deleteBadgeMapping, readBadgePayload, saveBadgeMapping } from "./lib/local-store";
import { type BadgePayload } from "./lib/server";

const form = document.querySelector<HTMLFormElement>("#mapping-form");
const linkedinUrlInput = document.querySelector<HTMLInputElement>("#linkedin-url");
const nameInput = document.querySelector<HTMLInputElement>("#fallback-name");
const badgesInput = document.querySelector<HTMLInputElement>("#badges");
const refreshButton = document.querySelector<HTMLButtonElement>("#refresh-data");
const resetButton = document.querySelector<HTMLButtonElement>("#reset-form");
const storageState = document.querySelector<HTMLElement>("#storage-state");
const viewer = document.querySelector<HTMLElement>("#viewer");
const count = document.querySelector<HTMLElement>("#count");
const status = document.querySelector<HTMLElement>("#status");
const results = document.querySelector<HTMLUListElement>("#results");

function assertElement<T>(element: T | null, selector: string): T {
  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }

  return element;
}

const ui = {
  form: assertElement(form, "#mapping-form"),
  linkedinUrlInput: assertElement(linkedinUrlInput, "#linkedin-url"),
  nameInput: assertElement(nameInput, "#fallback-name"),
  badgesInput: assertElement(badgesInput, "#badges"),
  refreshButton: assertElement(refreshButton, "#refresh-data"),
  resetButton: assertElement(resetButton, "#reset-form"),
  storageState: assertElement(storageState, "#storage-state"),
  viewer: assertElement(viewer, "#viewer"),
  count: assertElement(count, "#count"),
  status: assertElement(status, "#status"),
  results: assertElement(results, "#results"),
};

function setStatus(message: string, isError = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle("error", isError);
}

function resetForm() {
  ui.linkedinUrlInput.value = "";
  ui.nameInput.value = "";
  ui.badgesInput.value = "";
}

function describeFollowUp(mapping: BadgePayload["mappings"][number]) {
  if (!mapping.followUp) {
    return null;
  }

  return `Follow-up due ${new Date(mapping.followUp.dueAt).toLocaleDateString()} and shows ${mapping.followUp.remindLeadDays} day(s) early.`;
}

function renderResults(payload: BadgePayload) {
  ui.results.innerHTML = "";
  ui.viewer.textContent = payload.viewer;
  ui.count.textContent = `${payload.mappings.length} mapping${payload.mappings.length === 1 ? "" : "s"}`;
  ui.storageState.textContent = "Local storage";

  for (const mapping of payload.mappings) {
    const item = document.createElement("li");
    item.className = "result";

    const top = document.createElement("div");
    top.className = "result-top";

    const identity = document.createElement("div");
    identity.className = "result-stack";

    const title = document.createElement("strong");
    title.textContent = mapping.name ?? "Profile mapping";

    const url = document.createElement("div");
    url.className = "url-text";
    url.textContent = mapping.linkedinUrl;

    identity.append(title, url);

    const actions = document.createElement("div");
    actions.className = "result-actions";

    const editButton = document.createElement("button");
    editButton.className = "ghost-button";
    editButton.textContent = "Edit";
    editButton.type = "button";
    editButton.addEventListener("click", () => {
      ui.linkedinUrlInput.value = mapping.linkedinUrl;
      ui.nameInput.value = mapping.name ?? "";
      ui.badgesInput.value = mapping.badgeLabels.join(", ");
      setStatus("Loaded mapping into the form.");
    });

    const deleteButton = document.createElement("button");
    deleteButton.className = "ghost-button destructive";
    deleteButton.textContent = "Delete";
    deleteButton.type = "button";
    deleteButton.addEventListener("click", async () => {
      deleteButton.disabled = true;

      try {
        const nextPayload = await deleteBadgeMapping(mapping.id);
        renderResults(nextPayload);
        setStatus("Mapping deleted.");
      } catch (error) {
        deleteButton.disabled = false;
        setStatus(error instanceof Error ? error.message : "Unable to delete mapping.", true);
      }
    });

    actions.append(editButton, deleteButton);
    top.append(identity, actions);

    const badges = document.createElement("div");
    badges.className = "result-badges";
    badges.textContent = mapping.badgeLabels.join(", ");

    item.append(top, badges);

    if (mapping.userTags.length > 0) {
      const tags = document.createElement("div");
      tags.className = "result-meta";
      tags.textContent = `Tags: ${mapping.userTags.map((tag) => tag.label).join(", ")}`;
      item.append(tags);
    }

    const followUp = describeFollowUp(mapping);

    if (followUp) {
      const followUpSummary = document.createElement("div");
      followUpSummary.className = "result-meta";
      followUpSummary.textContent = followUp;
      item.append(followUpSummary);
    }

    ui.results.append(item);
  }
}

async function refreshMappings(nextStatusMessage = "Mappings refreshed.") {
  try {
    const payload = await readBadgePayload();
    renderResults(payload);
    setStatus(nextStatusMessage);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Unable to read local mappings.", true);
  }
}

async function handleSubmit(event: SubmitEvent) {
  event.preventDefault();
  setStatus("");

  try {
    const payload = await saveBadgeMapping({
      linkedinUrl: ui.linkedinUrlInput.value,
      name: ui.nameInput.value || null,
      badges: ui.badgesInput.value,
    });

    renderResults(payload);
    resetForm();
    setStatus("Mapping saved to local storage.");
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Unable to save mapping.", true);
  }
}

ui.form.addEventListener("submit", (event) => {
  void handleSubmit(event as SubmitEvent);
});

ui.refreshButton.addEventListener("click", () => {
  void refreshMappings("Mappings refreshed from local storage.");
});

ui.resetButton.addEventListener("click", () => {
  resetForm();
  setStatus("Form reset.");
});

void refreshMappings();
