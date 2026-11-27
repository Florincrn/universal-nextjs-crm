import { redirect } from "next/navigation";
import { hasAnyUsers } from "@/lib/security/auth";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export default function SetupPage() {
  if (hasAnyUsers()) {
    redirect("/login");
  }
  return <SetupForm />;
}
