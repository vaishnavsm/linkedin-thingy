import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { getServerSession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const session = await getServerSession();

  if (!session) {
    redirect("/sign-in");
  }

  const viewerLabel = session.user.name ?? session.user.email ?? "Unknown user";

  return <DashboardShell viewerLabel={viewerLabel} email={session.user.email} />;
}
