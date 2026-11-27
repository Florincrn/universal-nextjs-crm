import * as React from "react";
import { cmsConfig } from "@cms-config";
import { getNavShellCounts } from "@/lib/dashboard-data";
import { requireDashboardSession } from "@/lib/security/auth";
import { AppShell } from "@/components/layout/app-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const session = await requireDashboardSession();
  const counts = getNavShellCounts();

  const collections = Object.entries(cmsConfig.collections).map(([slug, def]) => ({
    slug,
    label: def.label,
    icon: def.icon,
  }));

  return (
    <AppShell
      brand={{
        name: cmsConfig.brand.name,
        domain: cmsConfig.brand.domain,
        logoText: cmsConfig.brand.logoText ?? cmsConfig.brand.name,
        logoUrl: cmsConfig.brand.logoUrl,
      }}
      user={{
        name: session.user.name,
        email: session.user.email,
        rolePreset: session.user.rolePreset,
      }}
      collections={collections}
      counts={{
        pendingDrafts: counts.pendingDrafts,
        newLeads: counts.newLeads,
        publishedVersion: counts.publishedVersion,
      }}
    >
      {children}
    </AppShell>
  );
}
