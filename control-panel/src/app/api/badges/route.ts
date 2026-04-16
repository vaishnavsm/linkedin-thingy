import { auth } from "@/lib/auth";
import {
  buildBadgeDescriptors,
  normalizeLinkedInUrl,
  normalizeName,
  normalizeTagLabel,
  parseBadgeLabels,
} from "@/lib/badges";
import { createCorsHeaders, createPreflightResponse } from "@/lib/cors";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const corsOptions = {
  allowCredentials: true,
  allowHeaders: ["Content-Type"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
};

type BadgeMutation =
  | {
      type?: "add-tag";
      mappingId?: string;
      label?: string;
    }
  | {
      type?: "add-temporary-tag";
      mappingId?: string;
      label?: string;
      days?: number;
    }
  | {
      type?: "set-follow-up";
      mappingId?: string;
      dueInDays?: number;
      remindLeadDays?: number;
    }
  | {
      type?: "delete-tag";
      mappingId?: string;
      tagId?: string;
    }
  | {
      type?: "clear-follow-up";
      mappingId?: string;
    };

async function getSession(request: Request) {
  return auth.api.getSession({
    headers: request.headers,
  });
}

async function requireSession(request: Request) {
  const session = await getSession(request);
  const corsHeaders = createCorsHeaders(request, corsOptions);

  if (!session) {
    return {
      corsHeaders,
      session: null,
      response: Response.json(
        { error: "Unauthorized" },
        {
          status: 401,
          headers: corsHeaders,
        },
      ),
    };
  }

  return {
    corsHeaders,
    session,
    response: null,
  };
}

function viewerLabelFor(session: NonNullable<Awaited<ReturnType<typeof getSession>>>) {
  return session.user.name ?? session.user.email ?? session.user.username ?? "Unknown user";
}

async function listMappings(ownerId: string) {
  const now = new Date();
  const mappings = await prisma.badgeMapping.findMany({
    where: {
      ownerId,
    },
    orderBy: {
      updatedAt: "desc",
    },
    include: {
      userTags: {
        orderBy: [
          {
            createdAt: "asc",
          },
          {
            updatedAt: "asc",
          },
        ],
      },
    },
  });

  return mappings.map((mapping) => ({
    id: mapping.id,
    linkedinUrl: mapping.linkedinUrl,
    normalizedLinkedinUrl: mapping.normalizedLinkedinUrl,
    name: mapping.name,
    normalizedName: mapping.normalizedName,
    badgeLabels: mapping.badgeLabels,
    badges: buildBadgeDescriptors(mapping.badgeLabels),
    userTags: mapping.userTags
      .filter((tag) => tag.kind !== "TEMPORARY" || !tag.expiresAt || tag.expiresAt > now)
      .map((tag) => ({
        id: tag.id,
        label: tag.label,
        kind: tag.kind === "TEMPORARY" ? "temporary" : "manual",
        expiresAt: tag.expiresAt?.toISOString() ?? null,
      })),
    followUp:
      mapping.followUpDueAt && mapping.followUpLeadDays !== null
        ? {
            dueAt: mapping.followUpDueAt.toISOString(),
            remindLeadDays: mapping.followUpLeadDays,
          }
        : null,
    updatedAt: mapping.updatedAt.toISOString(),
  }));
}

async function responseWithMappings(request: Request, userId: string, viewer: string) {
  const corsHeaders = createCorsHeaders(request, corsOptions);

  return Response.json(
    {
      viewer,
      mappings: await listMappings(userId),
    },
    {
      headers: corsHeaders,
    },
  );
}

function badRequest(request: Request, message: string, status = 400) {
  return Response.json(
    { error: message },
    {
      status,
      headers: createCorsHeaders(request, corsOptions),
    },
  );
}

async function assertOwnedMapping(mappingId: string, ownerId: string) {
  return prisma.badgeMapping.findFirst({
    where: {
      id: mappingId,
      ownerId,
    },
  });
}

function parsePositiveInteger(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
    return null;
  }

  return value;
}

function parseNonNegativeInteger(value: unknown) {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return null;
  }

  return value;
}

export async function OPTIONS(request: Request) {
  return createPreflightResponse(request, corsOptions);
}

export async function GET(request: Request) {
  const { response, session } = await requireSession(request);

  if (response || !session) {
    return response;
  }

  return responseWithMappings(request, session.user.id, viewerLabelFor(session));
}

export async function POST(request: Request) {
  const { response, session } = await requireSession(request);

  if (response || !session) {
    return response;
  }

  const payload = (await request.json().catch(() => null)) as
    | {
        linkedinUrl?: string;
        name?: string | null;
        badges?: string | string[];
      }
    | null;

  const normalizedLinkedinUrl = normalizeLinkedInUrl(payload?.linkedinUrl);
  const badgeLabels = parseBadgeLabels(payload?.badges ?? []);
  const name = payload?.name?.trim() || null;
  const normalizedName = normalizeName(name);

  if (!normalizedLinkedinUrl) {
    return badRequest(request, "A valid LinkedIn URL is required.");
  }

  if (badgeLabels.length === 0) {
    return badRequest(request, "At least one badge is required.");
  }

  await prisma.badgeMapping.upsert({
    where: {
      ownerId_normalizedLinkedinUrl: {
        ownerId: session.user.id,
        normalizedLinkedinUrl,
      },
    },
    create: {
      ownerId: session.user.id,
      linkedinUrl: normalizedLinkedinUrl,
      normalizedLinkedinUrl,
      name,
      normalizedName,
      badgeLabels,
    },
    update: {
      linkedinUrl: normalizedLinkedinUrl,
      name,
      normalizedName,
      badgeLabels,
    },
  });

  return responseWithMappings(request, session.user.id, viewerLabelFor(session));
}

export async function PATCH(request: Request) {
  const { response, session } = await requireSession(request);

  if (response || !session) {
    return response;
  }

  const payload = (await request.json().catch(() => null)) as BadgeMutation | null;

  if (!payload?.type || !payload.mappingId) {
    return badRequest(request, "A mapping id and mutation type are required.");
  }

  const mapping = await assertOwnedMapping(payload.mappingId, session.user.id);

  if (!mapping) {
    return badRequest(request, "Unable to find that badge mapping.", 404);
  }

  if (payload.type === "add-tag") {
    const label = normalizeTagLabel(payload.label ?? "");

    if (!label) {
      return badRequest(request, "A tag label is required.");
    }

    await prisma.userTag.upsert({
      where: {
        mappingId_normalizedLabel_kind: {
          mappingId: mapping.id,
          normalizedLabel: label.toLowerCase(),
          kind: "MANUAL",
        },
      },
      create: {
        mappingId: mapping.id,
        label,
        normalizedLabel: label.toLowerCase(),
        kind: "MANUAL",
      },
      update: {
        label,
        expiresAt: null,
      },
    });
  }

  if (payload.type === "add-temporary-tag") {
    const label = normalizeTagLabel(payload.label ?? "");
    const days = parsePositiveInteger(payload.days);

    if (!label) {
      return badRequest(request, "A temporary tag label is required.");
    }

    if (!days) {
      return badRequest(request, "Temporary tags need a whole number of days.");
    }

    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await prisma.userTag.upsert({
      where: {
        mappingId_normalizedLabel_kind: {
          mappingId: mapping.id,
          normalizedLabel: label.toLowerCase(),
          kind: "TEMPORARY",
        },
      },
      create: {
        mappingId: mapping.id,
        label,
        normalizedLabel: label.toLowerCase(),
        kind: "TEMPORARY",
        expiresAt,
      },
      update: {
        label,
        expiresAt,
      },
    });
  }

  if (payload.type === "set-follow-up") {
    const dueInDays = parsePositiveInteger(payload.dueInDays);
    const remindLeadDays = parseNonNegativeInteger(payload.remindLeadDays);

    if (!dueInDays) {
      return badRequest(request, "Follow-up days must be a whole number greater than zero.");
    }

    if (remindLeadDays === null) {
      return badRequest(request, "Early reminder days must be zero or more.");
    }

    if (remindLeadDays > dueInDays) {
      return badRequest(request, "Early reminder days cannot exceed the follow-up days.");
    }

    await prisma.badgeMapping.update({
      where: {
        id: mapping.id,
      },
      data: {
        followUpDueAt: new Date(Date.now() + dueInDays * 24 * 60 * 60 * 1000),
        followUpLeadDays: remindLeadDays,
      },
    });
  }

  if (payload.type === "delete-tag") {
    if (!payload.tagId) {
      return badRequest(request, "A tag id is required to delete a tag.");
    }

    await prisma.userTag.deleteMany({
      where: {
        id: payload.tagId,
        mappingId: mapping.id,
      },
    });
  }

  if (payload.type === "clear-follow-up") {
    await prisma.badgeMapping.update({
      where: {
        id: mapping.id,
      },
      data: {
        followUpDueAt: null,
        followUpLeadDays: null,
      },
    });
  }

  return responseWithMappings(request, session.user.id, viewerLabelFor(session));
}

export async function DELETE(request: Request) {
  const { response, session } = await requireSession(request);

  if (response || !session) {
    return response;
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return badRequest(request, "Missing badge mapping id.");
  }

  await prisma.badgeMapping.deleteMany({
    where: {
      id,
      ownerId: session.user.id,
    },
  });

  return responseWithMappings(request, session.user.id, viewerLabelFor(session));
}
