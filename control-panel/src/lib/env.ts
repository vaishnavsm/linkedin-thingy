const DEVELOPMENT_EXTENSION_ORIGINS = ["chrome-extension://*", "moz-extension://*"];

function parseCsv(value: string | undefined) {
  return value
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function getServerEnv() {
  const betterAuthUrl = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";

  return {
    databaseUrl:
      process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/linkedin_label",
    betterAuthSecret:
      process.env.BETTER_AUTH_SECRET ??
      "dev-secret-4f4a3b1c9e2d7f8a6b5c4d3e2f1a0b9c",
    betterAuthUrl,
  };
}

export function getExtensionTrustedOrigins() {
  return parseCsv(process.env.EXTENSION_TRUSTED_ORIGINS) ?? DEVELOPMENT_EXTENSION_ORIGINS;
}

export function isGoogleAuthEnabled() {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function shouldUseCrossSiteCookies() {
  const { betterAuthUrl } = getServerEnv();

  try {
    const parsed = new URL(betterAuthUrl);
    return parsed.protocol === "https:" || parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}
