import browser from "webextension-polyfill";

type PopupState = {
  baseUrl: string;
  token: string;
};

type LeadPayload = {
  viewer: string;
  leads: Array<{
    id: string;
    company: string;
    label: string;
    score: number;
  }>;
};

const DEFAULT_BASE_URL = "http://localhost:3000";

const form = document.querySelector<HTMLFormElement>("#auth-form");
const baseUrlInput = document.querySelector<HTMLInputElement>("#base-url");
const usernameInput = document.querySelector<HTMLInputElement>("#username");
const passwordInput = document.querySelector<HTMLInputElement>("#password");
const fetchButton = document.querySelector<HTMLButtonElement>("#fetch-data");
const clearButton = document.querySelector<HTMLButtonElement>("#clear-token");
const openServerLink = document.querySelector<HTMLAnchorElement>("#open-server");
const tokenState = document.querySelector<HTMLElement>("#token-state");
const viewer = document.querySelector<HTMLElement>("#viewer");
const status = document.querySelector<HTMLElement>("#status");
const results = document.querySelector<HTMLUListElement>("#results");

function assertElement<T>(element: T | null, selector: string): T {
  if (!element) {
    throw new Error(`Missing element: ${selector}`);
  }

  return element;
}

const ui = {
  form: assertElement(form, "#auth-form"),
  baseUrlInput: assertElement(baseUrlInput, "#base-url"),
  usernameInput: assertElement(usernameInput, "#username"),
  passwordInput: assertElement(passwordInput, "#password"),
  fetchButton: assertElement(fetchButton, "#fetch-data"),
  clearButton: assertElement(clearButton, "#clear-token"),
  openServerLink: assertElement(openServerLink, "#open-server"),
  tokenState: assertElement(tokenState, "#token-state"),
  viewer: assertElement(viewer, "#viewer"),
  status: assertElement(status, "#status"),
  results: assertElement(results, "#results"),
};

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
}

async function readState(): Promise<PopupState> {
  const stored = await browser.storage.local.get(["baseUrl", "token"]);

  return {
    baseUrl: normalizeBaseUrl((stored.baseUrl as string | undefined) ?? DEFAULT_BASE_URL),
    token: (stored.token as string | undefined) ?? "",
  };
}

async function writeState(nextState: Partial<PopupState>) {
  await browser.storage.local.set(nextState);
}

function setStatus(message: string, isError = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle("error", isError);
}

function setTokenState(token: string) {
  ui.tokenState.textContent = token ? "Ready" : "No token";
}

function updateServerLink(baseUrl: string) {
  ui.openServerLink.href = baseUrl;
}

function renderResults(payload: LeadPayload | null) {
  ui.results.innerHTML = "";
  ui.viewer.textContent = payload?.viewer ?? "-";

  if (!payload) {
    return;
  }

  for (const lead of payload.leads) {
    const item = document.createElement("li");
    item.className = "result";
    item.innerHTML = `
      <div class="result-top">
        <strong>${lead.company}</strong>
        <span class="score">${lead.score}/100</span>
      </div>
      <div>${lead.label}</div>
    `;
    ui.results.append(item);
  }
}

async function refreshState() {
  const state = await readState();
  ui.baseUrlInput.value = state.baseUrl;
  updateServerLink(state.baseUrl);
  setTokenState(state.token);
}

function extractErrorMessage(payload: unknown) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const message = "message" in payload ? payload.message : null;
  const error = "error" in payload ? payload.error : null;

  if (typeof message === "string") {
    return message;
  }

  if (typeof error === "string") {
    return error;
  }

  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }

  return null;
}

async function signIn(event: SubmitEvent) {
  event.preventDefault();

  const baseUrl = normalizeBaseUrl(ui.baseUrlInput.value);
  const username = ui.usernameInput.value.trim();
  const password = ui.passwordInput.value;

  setStatus("");
  updateServerLink(baseUrl);
  await writeState({ baseUrl });

  try {
    const response = await fetch(`${baseUrl}/api/auth/sign-in/username`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
        password,
      }),
    });

    const authToken = response.headers.get("set-auth-token") ?? "";

    if (!response.ok || !authToken) {
      const payload = (await response.json().catch(() => null)) as unknown;
      setStatus(extractErrorMessage(payload) ?? "Sign in failed.", true);
      return;
    }

    await writeState({ baseUrl, token: authToken });
    setTokenState(authToken);
    setStatus("Signed in.");
    ui.passwordInput.value = "";
    await fetchData();
  } catch {
    setStatus("Network or CORS error.", true);
  }
}

async function fetchData() {
  const { baseUrl, token } = await readState();

  updateServerLink(baseUrl);
  setTokenState(token);

  if (!token) {
    setStatus("No token.", true);
    renderResults(null);
    return;
  }

  try {
    const response = await fetch(`${baseUrl}/api/mock-data`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as unknown;
      setStatus(extractErrorMessage(payload) ?? "Fetch failed.", true);

      if (response.status === 401) {
        await writeState({ token: "" });
        setTokenState("");
      }

      renderResults(null);
      return;
    }

    const payload = (await response.json()) as LeadPayload;
    renderResults(payload);
    setStatus("Fetched.");
  } catch {
    setStatus("Network or CORS error.", true);
    renderResults(null);
  }
}

async function clearToken() {
  await writeState({ token: "" });
  setTokenState("");
  renderResults(null);
  setStatus("Cleared.");
}

ui.form.addEventListener("submit", (event) => {
  void signIn(event as SubmitEvent);
});

ui.fetchButton.addEventListener("click", () => {
  void fetchData();
});

ui.clearButton.addEventListener("click", () => {
  void clearToken();
});

ui.baseUrlInput.addEventListener("change", async () => {
  const baseUrl = normalizeBaseUrl(ui.baseUrlInput.value);
  ui.baseUrlInput.value = baseUrl;
  updateServerLink(baseUrl);
  await writeState({ baseUrl });
});

void refreshState();
