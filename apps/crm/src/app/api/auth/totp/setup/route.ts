import { NextResponse } from "next/server";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { z } from "zod";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import {
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  normalizeRecoveryCode,
  randomId,
  sha256Hex,
} from "@/lib/security/crypto";
import { consumeTotpCodeOnce, elevateSessionMfa, requireApiAuth } from "@/lib/security/auth";
import { writeSecurityLog } from "@/lib/security/audit";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, { allowUnverifiedMfa: true });
  if ("error" in auth) return auth.error;

  const { user } = auth.session;
  if (user.totpEnabled) {
    return NextResponse.json(
      { error: "2FA is already enabled for this account." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const row = sqlite.prepare(`SELECT totp_secret_enc FROM users WHERE id = ?`).get(user.id) as
    { totp_secret_enc: string | null } | undefined;

  let secret: string;
  if (row?.totp_secret_enc) {
    secret = decryptSecret(row.totp_secret_enc);
  } else {
    secret = authenticator.generateSecret();
    sqlite
      .prepare(`UPDATE users SET totp_secret_enc = ?, updated_at = ? WHERE id = ?`)
      .run(encryptSecret(secret), Date.now(), user.id);
  }

  const otpauthUrl = authenticator.keyuri(user.email, `${cmsConfig.brand.name} CRM`, secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, {
    margin: 1,
    width: 220,
    color: { dark: "#0f172a", light: "#ffffff" },
  });

  return NextResponse.json(
    { secret, qrDataUrl, email: user.email },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const ConfirmTotpSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit code from your Authenticator app."),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, { allowUnverifiedMfa: true });
  if ("error" in auth) return auth.error;

  const { session } = auth;
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit({
    key: `auth:totp-setup:${session.user.id}:${ip}`,
    limit: 10,
    windowMs: 5 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/totp/setup",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many 2FA setup attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = ConfirmTotpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid code." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const row = sqlite
    .prepare(`SELECT totp_secret_enc FROM users WHERE id = ?`)
    .get(session.user.id) as { totp_secret_enc: string | null } | undefined;

  if (!row?.totp_secret_enc) {
    return NextResponse.json(
      { error: "No TOTP secret initialized. Please reload the page." },
      { status: 400 },
    );
  }

  const secret = decryptSecret(row.totp_secret_enc);
  const isValid =
    authenticator.verify({ token: parsed.data.code, secret }) &&
    consumeTotpCodeOnce(session.user.id, parsed.data.code);
  if (!isValid) {
    writeSecurityLog({
      severity: "warning",
      category: "auth",
      action: "auth.2fa.enroll_failed",
      actorId: session.user.id,
      actorEmail: session.user.email,
      ipAddress: ip,
    });
    return NextResponse.json(
      { error: "Incorrect TOTP code. Check your phone clock and try again." },
      { status: 401 },
    );
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const now = Date.now();

  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(`UPDATE users SET totp_enabled = 1, updated_at = ? WHERE id = ?`)
      .run(now, session.user.id);
    sqlite.prepare(`DELETE FROM recovery_codes WHERE user_id = ?`).run(session.user.id);
    const ins = sqlite.prepare(
      `INSERT INTO recovery_codes (id, user_id, code_hash, created_at) VALUES (?, ?, ?, ?)`,
    );
    for (const code of recoveryCodes) {
      ins.run(randomId("rec"), session.user.id, sha256Hex(normalizeRecoveryCode(code)), now);
    }
  });
  tx();

  const ua = req.headers.get("user-agent");
  await elevateSessionMfa(session.sessionId, session.user.id, ip, ua);

  writeSecurityLog({
    severity: "info",
    category: "auth",
    action: "auth.2fa.enabled",
    actorId: session.user.id,
    actorEmail: session.user.email,
    ipAddress: ip,
    userAgent: ua,
  });

  return NextResponse.json(
    { ok: true, recoveryCodes },
    { headers: { "Cache-Control": "no-store" } },
  );
}
