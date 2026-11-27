import { redirect } from "next/navigation";
import { getCurrentSession, hasAnyUsers } from "@/lib/security/auth";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (!hasAnyUsers()) {
    redirect("/setup");
  }
  const session = await getCurrentSession();
  if (session?.mfaVerified) {
    redirect("/");
  }
  return <LoginForm />;
}
