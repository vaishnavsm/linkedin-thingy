import { auth } from "@/lib/auth";
import { createCorsHeaders, createPreflightResponse } from "@/lib/cors";
import { createMockLeadPayload } from "@/lib/mock-data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function OPTIONS(request: Request) {
  return createPreflightResponse(request);
}

export async function GET(request: Request) {
  const session = await auth.api.getSession({
    headers: request.headers,
  });
  const corsHeaders = createCorsHeaders(request);

  if (!session) {
    return Response.json(
      { error: "Unauthorized" },
      {
        status: 401,
        headers: corsHeaders,
      },
    );
  }

  return Response.json(createMockLeadPayload(session.user), {
    headers: corsHeaders,
  });
}
