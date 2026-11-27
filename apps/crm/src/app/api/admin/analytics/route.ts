import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/auth";
import { parseIntParam } from "@/lib/security/cors";
import { canAccessSection } from "@/lib/security/rbac";
import { getFirstPartyAnalytics } from "@/lib/analytics/funnel-engine";
import { getGa4Insights } from "@/lib/analytics/ga4";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "analytics", "read"),
  });
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const days = parseIntParam(url.searchParams.get("days"), 30, 1, 365);
  const includeGa4 = url.searchParams.get("includeGa4") !== "0";

  const firstParty = getFirstPartyAnalytics(days);
  const ga4 = includeGa4 ? await getGa4Insights(days) : null;

  return NextResponse.json({ firstParty, ga4 });
}
