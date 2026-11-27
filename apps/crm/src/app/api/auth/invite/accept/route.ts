import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { hashPassword, randomId, sha256Hex } from "@/lib/security/crypto";
import { createSessionCookie } from "@/lib/security/auth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";

const AcceptInviteSchema = z.object({
  token: z.string().min(20),
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters.")
    .max(128)
    .regex(/[A-Z]/, "Password must include at least one uppercase letter.")
    .regex(/[0-9]/, "Password must include at least one number."),
});

export async function POST(req: Request) {
  const csrfErr = verifySameOriginCsrf(req);
  if (csrfErr) return csrfErr;

  const ip = getClientIp(req.headers);
  const rl = checkRateLimit({
    key: `auth:invite:${ip}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/invite/accept",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many attempts." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = AcceptInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const tokenHash = sha256Hex(parsed.data.token);
  const now = Date.now();
  const userId = randomId("usr");
  let inviteEmail = "";

  try {
    const tx = sqlite.transaction(() => {
      const invite = sqlite
        .prepare(
          `SELECT id, email, role_preset, permissions_json
           FROM invites
           WHERE token_hash = ? AND used_at IS NULL AND expires_at >= ?
           LIMIT 1`,
        )
        .get(tokenHash, now) as
        | {
            id: string;
            email: string;
            role_preset: string;
            permissions_json: string;
          }
        | undefined;

      if (!invite) {
        throw new Error("INVALID_INVITE");
      }

      const claimed = sqlite
        .prepare(
          `UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at >= ?`,
        )
        .run(now, invite.id, now);
      if (claimed.changes !== 1) {
        throw new Error("INVALID_INVITE");
      }

      inviteEmail = invite.email.toLowerCase();
      sqlite
        .prepare(
          `INSERT INTO users (
            id, email, name, password_hash, role_preset, permissions_json,
            totp_enabled, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
        )
        .run(
          userId,
          inviteEmail,
          parsed.data.name,
          hashPassword(parsed.data.password),
          invite.role_preset,
          invite.permissions_json,
          now,
          now,
        );
    });
    tx.immediate();
  } catch (err) {
    if (err instanceof Error && err.message === "INVALID_INVITE") {
      return NextResponse.json({ error: "Invite link is invalid or expired." }, { status: 400 });
    }
    return NextResponse.json(
      { error: "An account with this email already exists." },
      { status: 409 },
    );
  }

  await createSessionCookie({
    userId,
    mfaVerified: false,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
  });

  writeSecurityLog({
    severity: "info",
    category: "rbac",
    action: "rbac.invite.accepted",
    actorId: userId,
    actorEmail: inviteEmail,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
    resourceType: "user",
    resourceId: userId,
  });

  return NextResponse.json({ ok: true, next: "/totp-setup" });
}
