import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { hashPassword, verifyPassword } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Current password is required.").max(128),
  newPassword: z
    .string()
    .min(12, "New password must be at least 12 characters.")
    .max(128)
    .regex(/[A-Z]/, "New password must include at least one uppercase letter.")
    .regex(/[0-9]/, "New password must include at least one number."),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const ip = getClientIp(req.headers);
  const rl = checkRateLimit({
    key: `auth:password:${auth.session.user.id}`,
    limit: 5,
    windowMs: 15 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/password",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many password change attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = ChangePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid password input." },
      { status: 400 },
    );
  }

  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return NextResponse.json(
      { error: "New password must be different from your current password." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const user = sqlite
    .prepare(`SELECT id, password_hash FROM users WHERE id = ? LIMIT 1`)
    .get(auth.session.user.id) as { id: string; password_hash: string } | undefined;

  if (!user || !verifyPassword(parsed.data.currentPassword, user.password_hash)) {
    writeSecurityLog({
      severity: "warning",
      category: "auth",
      action: "auth.password.change_failed",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: ip,
      resourceType: "user",
      resourceId: auth.session.user.id,
    });
    return NextResponse.json({ error: "Current password is incorrect." }, { status: 400 });
  }

  const now = Date.now();
  const nextHash = hashPassword(parsed.data.newPassword);

  sqlite.transaction(() => {
    sqlite
      .prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`)
      .run(nextHash, now, user.id);
    sqlite
      .prepare(
        `UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id != ? AND revoked_at IS NULL`,
      )
      .run(now, user.id, auth.session.sessionId);
  })();

  writeSecurityLog({
    severity: "warning",
    category: "auth",
    action: "auth.password.changed",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: ip,
    resourceType: "user",
    resourceId: user.id,
  });

  return NextResponse.json({ ok: true });
}
