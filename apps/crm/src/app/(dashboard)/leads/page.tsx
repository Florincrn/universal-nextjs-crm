import { getInitialLeadsData } from "@/lib/dashboard-data";
import { LeadsClient } from "./leads-client";

export const dynamic = "force-dynamic";

export default function LeadsPage() {
  const { leads, initialJourney } = getInitialLeadsData();
  return <LeadsClient initialLeads={leads} initialJourney={initialJourney} />;
}
