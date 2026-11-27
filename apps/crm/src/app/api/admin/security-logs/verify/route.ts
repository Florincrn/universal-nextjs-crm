import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/security/auth";
import { verifySecurityLogChain, writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canViewSecurityLogs,
  });
  if ("error" in auth) return auth.error;

  const result = verifySecurityLogChain();

  writeSecurityLog({
    severity: result.valid ? "info" : "critical",
    category: "security",
    action: result.valid ? "security.logs.chain_verified" : "security.logs.tamper_detected",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    metadata: {
      totalChecked: result.totalChecked,
      brokenAtId: result.brokenAtId,
    },
  });

  return NextResponse.json(result);
}
