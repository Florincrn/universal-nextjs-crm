import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { burnPasswordVerifyTime, verifyPassword } from "@/lib/security/crypto";
import {
  createSessionCookie,
  LOCKOUT_DURATION_MS,
  LOCKOUT_MAX_ATTEMPTS,
} from "@/lib/security/auth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});

export async function POST(req: Request) {
  const csrfErr = verifySameOriginCsrf(req);
  if (csrfErr) return csrfErr;

  const ip = getClientIp(req.headers);
  const ua = req.headers.get("user-agent");

  const rl = checkRateLimit({
    key: `auth:login:${ip}`,
    limit: 12,
    windowMs: 5 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/login",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many sign-in attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid email or password." }, { status: 400 });
  }

  const { sqlite } = getDb();
  const email = parsed.data.email.toLowerCase();
  const now = Date.now();

  const user = sqlite
    .prepare(
      `SELECT id, email, name, password_hash, totp_enabled, failed_attempts, locked_until, is_active
       FROM users WHERE email = ? LIMIT 1`,
    )
    .get(email) as
    | {
        id: string;
        email: string;
        name: string;
        password_hash: string;
        totp_enabled: number;
        failed_attempts: number;
        locked_until: number | null;
        is_active: number;
      }
    | undefined;

  if (!user || !user.is_active) {
    burnPasswordVerifyTime(parsed.data.password);
    writeSecurityLog({
      severity: "warning",
      category: "auth",
      action: "auth.login.failed",
      actorEmail: email,
      ipAddress: ip,
      userAgent: ua,
      metadata: { reason: "unknown_or_inactive" },
    });
    return NextResponse.json(
      { error: "Incorrect email or password." },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (user.locked_until && user.locked_until > now) {
    const minsLeft = Math.ceil((user.locked_until - now) / 60_000);
    return NextResponse.json(
      {
        error: `Account temporarily locked after failed attempts. Try again in ${minsLeft} min.`,
      },
      { status: 423 },
    );
  }

  const valid = verifyPassword(parsed.data.password, user.password_hash);
  if (!valid) {
    const attempts = user.failed_attempts + 1;
    const lockedUntil = attempts >= LOCKOUT_MAX_ATTEMPTS ? now + LOCKOUT_DURATION_MS : null;
    sqlite
      .prepare(
        `UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
      )
      .run(attempts, lockedUntil, now, user.id);

    writeSecurityLog({
      severity: lockedUntil ? "critical" : "warning",
      category: "auth",
      action: lockedUntil ? "auth.lockout" : "auth.login.failed",
      actorId: user.id,
      actorEmail: user.email,
      ipAddress: ip,
      userAgent: ua,
      metadata: { attempts, locked: Boolean(lockedUntil) },
    });

    return NextResponse.json({ error: "Incorrect email or password." }, { status: 401 });
  }

  // Reset failure counters
  sqlite
    .prepare(
      `UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE id = ?`,
    )
    .run(now, user.id);

  await createSessionCookie({
    userId: user.id,
    mfaVerified: false,
    ipAddress: ip,
    userAgent: ua,
  });

  writeSecurityLog({
    severity: "info",
    category: "auth",
    action: "auth.password.verified",
    actorId: user.id,
    actorEmail: user.email,
    ipAddress: ip,
    userAgent: ua,
    metadata: { totpEnabled: Boolean(user.totp_enabled) },
  });

  return NextResponse.json(
    {
      ok: true,
      next: user.totp_enabled ? "/totp-verify" : "/totp-setup",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
