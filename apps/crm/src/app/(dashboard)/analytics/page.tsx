import { getInitialAnalyticsData } from "@/lib/dashboard-data";
import { AnalyticsClient } from "./analytics-client";

export const dynamic = "force-dynamic";

export default function AnalyticsPage() {
  const { firstParty, ga4Configured } = getInitialAnalyticsData(30);
  return <AnalyticsClient initialFirstParty={firstParty} initialGa4Configured={ga4Configured} />;
}
