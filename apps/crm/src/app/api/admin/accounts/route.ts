import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import {
  countActiveUserManagers,
  parsePermissions,
  ROLE_PRESETS,
  type RolePreset,
} from "@/lib/security/rbac";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageUsers,
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const now = Date.now();

  const users = sqlite
    .prepare(
      `SELECT id, email, name, role_preset AS rolePreset, permissions_json AS permissionsJson,
              totp_enabled AS totpEnabled, is_active AS isActive, created_at AS createdAt
       FROM users ORDER BY created_at ASC`,
    )
    .all() as Array<{
    id: string;
    email: string;
    name: string;
    rolePreset: string;
    permissionsJson: string;
    totpEnabled: number;
    isActive: number;
    createdAt: number;
  }>;

  const invites = sqlite
    .prepare(
      `SELECT id, email, role_preset AS rolePreset, expires_at AS expiresAt, created_at AS createdAt
       FROM invites WHERE used_at IS NULL AND expires_at > ? ORDER BY created_at DESC`,
    )
    .all(now);

  const sessions = sqlite
    .prepare(
      `SELECT s.id, s.user_id AS userId, u.email AS userEmail, u.name AS userName,
              s.device_label AS deviceLabel, s.ip_address AS ipAddress,
              s.mfa_verified AS mfaVerified, s.last_seen_at AS lastSeenAt, s.created_at AS createdAt
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND s.expires_at > ?
       ORDER BY s.last_seen_at DESC`,
    )
    .all(now);

  return NextResponse.json({
    currentUserId: auth.session.user.id,
    currentSessionId: auth.session.sessionId,
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      name: u.name,
      rolePreset: u.rolePreset,
      permissions: parsePermissions(u.permissionsJson, u.rolePreset),
      totpEnabled: Boolean(u.totpEnabled),
      isActive: Boolean(u.isActive),
      createdAt: u.createdAt,
    })),
    invites,
    sessions,
  });
}

const SectionAccessEnum = z.enum(["none", "read", "write"]);
const PatchAccountSchema = z.object({
  userId: z.string().min(1),
  rolePreset: z.enum(["admin", "editor", "analyst", "viewer"]).optional(),
  isActive: z.boolean().optional(),
  resetTotp: z.boolean().optional(),
  permissions: z
    .object({
      sections: z.object({
        analytics: SectionAccessEnum,
        funnels: SectionAccessEnum,
        leads: SectionAccessEnum,
        pages: SectionAccessEnum,
        collections: SectionAccessEnum,
        media: SectionAccessEnum,
      }),
      canPublish: z.boolean(),
      canManageUsers: z.boolean(),
      canViewSecurityLogs: z.boolean(),
      canManageSettings: z.boolean(),
    })
    .optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageUsers,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = PatchAccountSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }

  const { sqlite } = getDb();
  const target = sqlite
    .prepare(
      `SELECT id, email, role_preset, permissions_json, is_active FROM users WHERE id = ? LIMIT 1`,
    )
    .get(parsed.data.userId) as
    | {
        id: string;
        email: string;
        role_preset: string;
        permissions_json: string;
        is_active: number;
      }
    | undefined;

  if (!target) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  if (parsed.data.resetTotp) {
    if (target.id === auth.session.user.id) {
      return NextResponse.json(
        {
          error:
            "You cannot reset your own 2FA here. Ask another administrator or use a recovery code.",
        },
        { status: 400 },
      );
    }

    const now = Date.now();
    sqlite.transaction(() => {
      sqlite
        .prepare(
          `UPDATE users SET totp_secret_enc = NULL, totp_enabled = 0, updated_at = ? WHERE id = ?`,
        )
        .run(now, target.id);
      sqlite.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).run(target.id);
      sqlite
        .prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
        .run(now, target.id);
    })();

    writeSecurityLog({
      severity: "warning",
      category: "rbac",
      action: "rbac.account.totp_reset",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: getClientIp(req.headers),
      resourceType: "user",
      resourceId: target.id,
      metadata: { targetEmail: target.email },
    });

    return NextResponse.json({ ok: true });
  }

  const currentPerms = parsePermissions(target.permissions_json, target.role_preset);
  const nextPreset: RolePreset =
    parsed.data.rolePreset ??
    ((target.role_preset as RolePreset) in ROLE_PRESETS
      ? (target.role_preset as RolePreset)
      : "viewer");
  const nextPerms =
    parsed.data.permissions ??
    (parsed.data.rolePreset ? ROLE_PRESETS[parsed.data.rolePreset] : currentPerms);
  const nextActive =
    parsed.data.isActive !== undefined ? parsed.data.isActive : Boolean(target.is_active);

  const wasManager = Boolean(target.is_active) && currentPerms.canManageUsers;
  const staysManager = nextActive && nextPerms.canManageUsers;

  if (wasManager && !staysManager && countActiveUserManagers(sqlite) <= 1) {
    return NextResponse.json(
      {
        error: "At least one active account with user management access must remain.",
      },
      { status: 400 },
    );
  }

  const now = Date.now();
  sqlite
    .prepare(
      `UPDATE users SET role_preset = ?, permissions_json = ?, is_active = ?, updated_at = ? WHERE id = ?`,
    )
    .run(nextPreset, JSON.stringify(nextPerms), nextActive ? 1 : 0, now, target.id);

  if (!nextActive) {
    sqlite
      .prepare(`UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`)
      .run(now, target.id);
  }

  writeSecurityLog({
    severity: "warning",
    category: "rbac",
    action: "rbac.account.updated",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "user",
    resourceId: target.id,
    before: {
      rolePreset: target.role_preset,
      isActive: Boolean(target.is_active),
      permissions: currentPerms,
    },
    after: {
      rolePreset: nextPreset,
      isActive: nextActive,
      permissions: nextPerms,
    },
  });

  return NextResponse.json({ ok: true });
}
