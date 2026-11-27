import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { randomId, randomToken, sha256Hex } from "@/lib/security/crypto";
import { ROLE_PRESETS } from "@/lib/security/rbac";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

const InviteSchema = z.object({
  email: z.string().trim().email("Invalid email address."),
  rolePreset: z.enum(["admin", "editor", "analyst", "viewer"]).default("editor"),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageUsers,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = InviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const email = parsed.data.email.toLowerCase();
  const existing = sqlite.prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`).get(email);
  if (existing) {
    return NextResponse.json(
      { error: "An account with this email already exists." },
      { status: 409 },
    );
  }

  const rawToken = randomToken(32);
  const inviteId = randomId("inv");
  const now = Date.now();
  const expiresAt = now + 72 * 60 * 60 * 1000; // 72 hours

  sqlite
    .prepare(
      `INSERT INTO invites (id, email, token_hash, role_preset, permissions_json, invited_by, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      inviteId,
      email,
      sha256Hex(rawToken),
      parsed.data.rolePreset,
      JSON.stringify(ROLE_PRESETS[parsed.data.rolePreset]),
      auth.session.user.id,
      expiresAt,
      now,
    );

  writeSecurityLog({
    severity: "info",
    category: "rbac",
    action: "rbac.invite.created",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "invite",
    resourceId: inviteId,
    metadata: { email, rolePreset: parsed.data.rolePreset },
  });

  const baseUrl = process.env.APP_URL?.replace(/\/$/, "") ?? "";
  return NextResponse.json({
    ok: true,
    inviteUrl: `${baseUrl}/invite/${rawToken}`,
    expiresAt,
  });
}
