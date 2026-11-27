import { redirect } from "next/navigation";
import { requireDashboardSession } from "@/lib/security/auth";
import { AccountsClient } from "./accounts-client";

export const dynamic = "force-dynamic";

export default async function AccountsPage() {
  const session = await requireDashboardSession();
  if (!session.user.permissions.canManageUsers) {
    redirect("/");
  }
  return <AccountsClient />;
}
