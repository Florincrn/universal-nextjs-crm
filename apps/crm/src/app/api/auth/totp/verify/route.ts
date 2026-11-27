import { NextResponse } from "next/server";
import { authenticator } from "otplib";
import { z } from "zod";
import { getDb } from "@/db";
import { decryptSecret, normalizeRecoveryCode, sha256Hex } from "@/lib/security/crypto";
import { consumeTotpCodeOnce, elevateSessionMfa, requireApiAuth } from "@/lib/security/auth";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";

const VerifySchema = z.object({
  code: z.string().trim().min(6).max(20),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, { allowUnverifiedMfa: true });
  if ("error" in auth) return auth.error;

  const { session } = auth;
  const ip = getClientIp(req.headers);
  const ua = req.headers.get("user-agent");

  const rl = checkRateLimit({
    key: `auth:totp:${session.user.id}:${ip}`,
    limit: 10,
    windowMs: 5 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/totp/verify",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many 2FA attempts. Please wait a few minutes." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = VerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid code." }, { status: 400 });
  }

  const { sqlite } = getDb();
  const row = sqlite
    .prepare(`SELECT totp_secret_enc, totp_enabled FROM users WHERE id = ?`)
    .get(session.user.id) as { totp_secret_enc: string | null; totp_enabled: number } | undefined;

  if (!row?.totp_enabled || !row.totp_secret_enc) {
    return NextResponse.json({ error: "2FA is not enabled." }, { status: 400 });
  }

  const code = parsed.data.code;
  let verifiedMethod: "totp" | "recovery" | null = null;

  if (/^\d{6}$/.test(code)) {
    const secret = decryptSecret(row.totp_secret_enc);
    if (
      authenticator.verify({ token: code, secret }) &&
      consumeTotpCodeOnce(session.user.id, code)
    ) {
      verifiedMethod = "totp";
    }
  }

  if (!verifiedMethod) {
    const normalizedHash = sha256Hex(normalizeRecoveryCode(code));
    // Atomic single-use redemption prevents concurrent TOCTOU reuse
    const info = sqlite
      .prepare(
        `UPDATE recovery_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL`,
      )
      .run(Date.now(), session.user.id, normalizedHash);

    if (info.changes === 1) {
      verifiedMethod = "recovery";
    }
  }

  if (!verifiedMethod) {
    writeSecurityLog({
      severity: "warning",
      category: "auth",
      action: "auth.2fa.failed",
      actorId: session.user.id,
      actorEmail: session.user.email,
      ipAddress: ip,
      userAgent: ua,
    });
    return NextResponse.json({ error: "Incorrect 2FA or recovery code." }, { status: 401 });
  }

  await elevateSessionMfa(session.sessionId, session.user.id, ip, ua);

  writeSecurityLog({
    severity: verifiedMethod === "recovery" ? "warning" : "info",
    category: "auth",
    action: verifiedMethod === "recovery" ? "auth.login.recovery_code_used" : "auth.login.success",
    actorId: session.user.id,
    actorEmail: session.user.email,
    ipAddress: ip,
    userAgent: ua,
  });

  return NextResponse.json(
    { ok: true, method: verifiedMethod, next: "/" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
