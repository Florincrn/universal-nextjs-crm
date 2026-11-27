import { getInitialFunnelsData } from "@/lib/dashboard-data";
import { requireDashboardSession } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import { FunnelsClient } from "./funnels-client";

export const dynamic = "force-dynamic";

export default async function FunnelsPage() {
  const session = await requireDashboardSession();
  const canManage = canAccessSection(session.user.permissions, "funnels", "write");
  const initialData = getInitialFunnelsData(30);
  return <FunnelsClient canManage={canManage} initialData={initialData} />;
}
