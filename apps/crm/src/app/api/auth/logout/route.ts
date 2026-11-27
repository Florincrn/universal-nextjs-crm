import { NextResponse } from "next/server";
import { clearSessionCookie, getCurrentSession } from "@/lib/security/auth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function POST(req: Request) {
  const csrfErr = verifySameOriginCsrf(req);
  if (csrfErr) return csrfErr;

  const session = await getCurrentSession();
  await clearSessionCookie(session?.sessionId);

  if (session) {
    writeSecurityLog({
      severity: "info",
      category: "auth",
      action: "auth.logout",
      actorId: session.user.id,
      actorEmail: session.user.email,
      ipAddress: getClientIp(req.headers),
      userAgent: req.headers.get("user-agent"),
    });
  }

  return NextResponse.json({ ok: true });
}
