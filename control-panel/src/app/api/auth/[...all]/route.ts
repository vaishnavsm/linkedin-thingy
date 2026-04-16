import { auth } from "@/lib/auth";
import { createPreflightResponse, withCors } from "@/lib/cors";
import { toNextJsHandler } from "better-auth/next-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const handler = toNextJsHandler(auth.handler);

const corsOptions = {
  allowCredentials: true,
  allowHeaders: ["Authorization", "Content-Type"],
  allowMethods: ["GET", "POST", "OPTIONS"],
  exposeHeaders: ["set-auth-token"],
};

export async function OPTIONS(request: Request) {
  return createPreflightResponse(request, corsOptions);
}

export async function GET(request: Request) {
  const response = await handler.GET(request);
  return withCors(request, response, corsOptions);
}

export async function POST(request: Request) {
  const response = await handler.POST(request);
  return withCors(request, response, corsOptions);
}
