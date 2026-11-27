import { redirect } from "next/navigation";
import { cmsConfig } from "@cms-config";
import { requireDashboardSession } from "@/lib/security/auth";
import { SettingsClient } from "./settings-client";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await requireDashboardSession();
  if (!session.user.permissions.canManageSettings) {
    redirect("/");
  }
  return <SettingsClient brand={cmsConfig.brand} />;
}
