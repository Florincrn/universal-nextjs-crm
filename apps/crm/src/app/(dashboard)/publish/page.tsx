import { getInitialPublishData } from "@/lib/dashboard-data";
import { requireDashboardSession } from "@/lib/security/auth";
import { PublishClient } from "./publish-client";

export const dynamic = "force-dynamic";

export default async function PublishPage() {
  const session = await requireDashboardSession();
  const { pending, snapshots } = getInitialPublishData();
  return (
    <PublishClient
      initialCanPublish={session.user.permissions.canPublish}
      initialPending={pending}
      initialSnapshots={snapshots}
    />
  );
}
