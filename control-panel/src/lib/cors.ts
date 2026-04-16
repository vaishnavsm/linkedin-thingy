import { getExtensionTrustedOrigins } from "@/lib/env";

type CorsOptions = {
  allowHeaders?: string[];
  allowMethods?: string[];
  exposeHeaders?: string[];
  allowCredentials?: boolean;
};

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTrustedOrigin(pattern: string, origin: string) {
  if (pattern === origin) {
    return true;
  }

  if (!pattern.includes("*")) {
    return false;
  }

  const regex = new RegExp(`^${escapeRegex(pattern).replace(/\\\*/g, ".*")}$`);
  return regex.test(origin);
}

function isExtensionOriginAllowed(origin: string) {
  return getExtensionTrustedOrigins().some((pattern) => matchesTrustedOrigin(pattern, origin));
}

export function createCorsHeaders(request: Request, options: CorsOptions = {}) {
  const origin = request.headers.get("origin");
  const headers: Record<string, string> = {};

  if (!origin || !isExtensionOriginAllowed(origin)) {
    return headers;
  }

  const allowHeaders = options.allowHeaders ?? ["Authorization", "Content-Type"];
  const allowMethods = options.allowMethods ?? ["GET", "OPTIONS"];
  const exposeHeaders = options.exposeHeaders ?? [];
  const allowCredentials = options.allowCredentials ?? false;

  headers["Access-Control-Allow-Origin"] = origin;
  headers["Access-Control-Allow-Headers"] = allowHeaders.join(", ");
  headers["Access-Control-Allow-Methods"] = allowMethods.join(", ");

  if (allowCredentials) {
    headers["Access-Control-Allow-Credentials"] = "true";
  }

  if (exposeHeaders.length > 0) {
    headers["Access-Control-Expose-Headers"] = exposeHeaders.join(", ");
  }

  headers.Vary = "Origin";

  return headers;
}

export function createPreflightResponse(request: Request, options: CorsOptions = {}) {
  const headers = createCorsHeaders(request, options);

  return new Response(null, {
    status: Object.keys(headers).length > 0 ? 204 : 403,
    headers,
  });
}

export function withCors(request: Request, response: Response, options: CorsOptions = {}) {
  const corsHeaders = createCorsHeaders(request, options);

  if (Object.keys(corsHeaders).length === 0) {
    return response;
  }

  const nextHeaders = new Headers(response.headers);

  for (const [key, value] of Object.entries(corsHeaders)) {
    nextHeaders.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
