import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { randomId, randomToken, sha256Hex } from "./crypto";
import { parsePermissions, type UserPermissions } from "./rbac";
import { verifySameOriginCsrf } from "./csrf";
import { writeSecurityLog } from "./audit";

export const SESSION_COOKIE_NAME =
  process.env.NODE_ENV === "production" ? "__Host-crnweb_session" : "crnweb_session";

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const LAST_SEEN_THROTTLE_MS = 60 * 1000; // update DB at most once per minute
const TOTP_REPLAY_TTL_MS = 90 * 1000; // covers current + adjacent 30s TOTP windows
const PRUNE_INTERVAL_MS = 10 * 60 * 1000;
const EXPIRED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export const LOCKOUT_MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes

const usedTotpCodes = new Map<string, number>();
let lastAuthPrune = 0;

/**
 * Marks a 6-digit TOTP code as consumed for 90 seconds to prevent replay within
 * the active validity window. Returns false if the code was already used.
 */
export function consumeTotpCodeOnce(userId: string, code: string): boolean {
  const now = Date.now();
  for (const [k, exp] of usedTotpCodes.entries()) {
    if (exp <= now) usedTotpCodes.delete(k);
  }
  const key = `${userId}:${sha256Hex(code)}`;
  if (usedTotpCodes.has(key)) {
    return false;
  }
  usedTotpCodes.set(key, now + TOTP_REPLAY_TTL_MS);
  return true;
}

export function resetTotpReplayGuard(): void {
  usedTotpCodes.clear();
}

function maybePruneExpiredAuthRecords(sqlite: ReturnType<typeof getDb>["sqlite"]): void {
  const now = Date.now();
  if (now - lastAuthPrune < PRUNE_INTERVAL_MS) return;
  lastAuthPrune = now;
  const cutoff = now - EXPIRED_RETENTION_MS;
  try {
    sqlite
      .prepare(
        `DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)`,
      )
      .run(cutoff, cutoff);
    sqlite
      .prepare(`DELETE FROM invites WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)`)
      .run(cutoff, cutoff);
  } catch {
    // Non-critical housekeeping
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  rolePreset: string;
  permissions: UserPermissions;
  totpEnabled: boolean;
  isActive: boolean;
}

export interface AuthSession {
  sessionId: string;
  mfaVerified: boolean;
  expiresAt: number;
  user: AuthUser;
}

export function hasAnyUsers(): boolean {
  const { sqlite } = getDb();
  const row = sqlite.prepare(`SELECT COUNT(*) AS c FROM users`).get() as { c: number };
  return (row?.c ?? 0) > 0;
}

export function parseDeviceLabel(ua: string | null): string {
  if (!ua) return "Unknown device";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /iPhone|iPad/.test(ua)
          ? "iOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "OS";
  return `${browser} on ${os}`;
}

export async function createSessionCookie(opts: {
  userId: string;
  mfaVerified: boolean;
  ipAddress: string | null;
  userAgent: string | null;
}): Promise<{ sessionId: string; rawToken: string }> {
  const { sqlite } = getDb();
  const rawToken = randomToken(32);
  const tokenHash = sha256Hex(rawToken);
  const sessionId = randomId("sess");
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  sqlite
    .prepare(
      `INSERT INTO sessions (
        id, user_id, token_hash, mfa_verified, ip_address, user_agent,
        device_label, expires_at, last_seen_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      sessionId,
      opts.userId,
      tokenHash,
      opts.mfaVerified ? 1 : 0,
      opts.ipAddress,
      opts.userAgent ? opts.userAgent.slice(0, 300) : null,
      parseDeviceLabel(opts.userAgent),
      expiresAt,
      now,
      now,
    );

  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(expiresAt),
  });

  return { sessionId, rawToken };
}

/**
 * Rotates session token on privilege elevation (e.g. completing MFA) to prevent
 * session fixation attacks.
 */
export async function elevateSessionMfa(
  oldSessionId: string,
  userId: string,
  ipAddress: string | null,
  userAgent: string | null,
): Promise<string> {
  const { sqlite } = getDb();
  sqlite.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`).run(Date.now(), oldSessionId);

  const { sessionId } = await createSessionCookie({
    userId,
    mfaVerified: true,
    ipAddress,
    userAgent,
  });
  return sessionId;
}

export async function clearSessionCookie(sessionId?: string): Promise<void> {
  if (sessionId) {
    const { sqlite } = getDb();
    sqlite.prepare(`UPDATE sessions SET revoked_at = ? WHERE id = ?`).run(Date.now(), sessionId);
  }
  const jar = await cookies();
  jar.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function getCurrentSession(): Promise<AuthSession | null> {
  // Local-dev-only preview bypass: strictly disabled in production builds
  if (process.env.NODE_ENV !== "production" && process.env.CRM_DEV_AUTO_LOGIN === "true") {
    const { sqlite } = getDb();
    const admin = sqlite
      .prepare(
        `SELECT id, email, name, role_preset AS rolePreset, permissions_json AS permissionsJson,
                totp_enabled AS totpEnabled, is_active AS isActive
         FROM users WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1`,
      )
      .get() as
      | {
          id: string;
          email: string;
          name: string;
          rolePreset: string;
          permissionsJson: string;
          totpEnabled: number;
          isActive: number;
        }
      | undefined;

    if (admin) {
      return {
        sessionId: "dev_auto_session",
        mfaVerified: true,
        expiresAt: Date.now() + SESSION_TTL_MS,
        user: {
          id: admin.id,
          email: admin.email,
          name: admin.name,
          rolePreset: admin.rolePreset,
          permissions: parsePermissions(admin.permissionsJson, admin.rolePreset),
          totpEnabled: Boolean(admin.totpEnabled),
          isActive: Boolean(admin.isActive),
        },
      };
    }
  }

  const jar = await cookies();
  const rawToken = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;

  const { sqlite } = getDb();
  maybePruneExpiredAuthRecords(sqlite);
  const tokenHash = sha256Hex(rawToken);
  const now = Date.now();

  const row = sqlite
    .prepare(
      `SELECT
        s.id AS sessionId,
        s.mfa_verified AS mfaVerified,
        s.expires_at AS expiresAt,
        s.last_seen_at AS lastSeenAt,
        u.id AS userId,
        u.email,
        u.name,
        u.role_preset AS rolePreset,
        u.permissions_json AS permissionsJson,
        u.totp_enabled AS totpEnabled,
        u.is_active AS isActive
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
        AND s.revoked_at IS NULL
        AND s.expires_at > ?
      LIMIT 1`,
    )
    .get(tokenHash, now) as
    | {
        sessionId: string;
        mfaVerified: number;
        expiresAt: number;
        lastSeenAt: number;
        userId: string;
        email: string;
        name: string;
        rolePreset: string;
        permissionsJson: string;
        totpEnabled: number;
        isActive: number;
      }
    | undefined;

  if (!row || !row.isActive) return null;

  if (now - row.lastSeenAt > LAST_SEEN_THROTTLE_MS) {
    sqlite.prepare(`UPDATE sessions SET last_seen_at = ? WHERE id = ?`).run(now, row.sessionId);
  }

  return {
    sessionId: row.sessionId,
    mfaVerified: Boolean(row.mfaVerified),
    expiresAt: row.expiresAt,
    user: {
      id: row.userId,
      email: row.email,
      name: row.name,
      rolePreset: row.rolePreset,
      permissions: parsePermissions(row.permissionsJson, row.rolePreset),
      totpEnabled: Boolean(row.totpEnabled),
      isActive: Boolean(row.isActive),
    },
  };
}

/**
 * Server Component guard for all dashboard pages.
 * Enforces: 1) bootstrap check -> 2) login -> 3) mandatory TOTP 2FA verification.
 */
export async function requireDashboardSession(): Promise<AuthSession> {
  if (!hasAnyUsers()) {
    redirect("/setup");
  }
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (!session.mfaVerified) {
    redirect(session.user.totpEnabled ? "/totp-verify" : "/totp-setup");
  }
  return session;
}

/**
 * Route Handler guard for all `/api/admin/*` endpoints.
 * Enforces CSRF same-origin, valid session, MFA verified, and optional RBAC check.
 */
export async function requireApiAuth(
  req: Request,
  opts?: {
    allowUnverifiedMfa?: boolean;
    checkPermission?: (perms: UserPermissions) => boolean;
  },
): Promise<{ session: AuthSession } | { error: NextResponse }> {
  const csrfErr = verifySameOriginCsrf(req);
  if (csrfErr) return { error: csrfErr };

  const session = await getCurrentSession();
  if (!session) {
    writeSecurityLog({
      severity: "warning",
      category: "api",
      action: "api.unauthorized",
      metadata: { path: new URL(req.url).pathname, method: req.method },
    });
    return {
      error: NextResponse.json({ error: "Authentication required." }, { status: 401 }),
    };
  }

  if (!opts?.allowUnverifiedMfa && !session.mfaVerified) {
    return {
      error: NextResponse.json({ error: "Two-factor verification is required." }, { status: 403 }),
    };
  }

  if (opts?.checkPermission && !opts.checkPermission(session.user.permissions)) {
    writeSecurityLog({
      severity: "warning",
      category: "rbac",
      action: "rbac.access_denied",
      actorId: session.user.id,
      actorEmail: session.user.email,
      metadata: { path: new URL(req.url).pathname, method: req.method },
    });
    return {
      error: NextResponse.json(
        { error: "You do not have permission for this action." },
        { status: 403 },
      ),
    };
  }

  return { session };
}
