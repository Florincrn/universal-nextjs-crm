import { redirect } from "next/navigation";
import { requireDashboardSession } from "@/lib/security/auth";
import { SecurityLogsClient } from "./security-logs-client";

export const dynamic = "force-dynamic";

export default async function SecurityLogsPage() {
  const session = await requireDashboardSession();
  if (!session.user.permissions.canViewSecurityLogs) {
    redirect("/");
  }
  return <SecurityLogsClient />;
}
