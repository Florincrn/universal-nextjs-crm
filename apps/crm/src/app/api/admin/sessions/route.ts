import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

const RevokeSchema = z.object({
  sessionId: z.string().min(1),
});

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageUsers,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = RevokeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Missing sessionId." }, { status: 400 });
  }

  const { sqlite } = getDb();
  sqlite
    .prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`)
    .run(Date.now(), parsed.data.sessionId);

  writeSecurityLog({
    severity: "warning",
    category: "auth",
    action: "auth.session.revoked",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "session",
    resourceId: parsed.data.sessionId,
  });

  return NextResponse.json({ ok: true });
}
