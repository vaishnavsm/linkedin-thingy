import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { buildBadgeDescriptors } from "@/lib/badges";
import { prisma } from "@/lib/prisma";
import { getServerSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession();
  const now = new Date();

  if (!session) {
    redirect("/sign-in");
  }

  const viewerLabel = session.user.name ?? session.user.email ?? "Unknown user";
  const mappings = await prisma.badgeMapping.findMany({
    where: {
      ownerId: session.user.id,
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

  return (
    <DashboardShell
      viewerLabel={viewerLabel}
      email={session.user.email}
      initialMappings={mappings.map((mapping) => ({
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
      }))}
    />
  );
}
