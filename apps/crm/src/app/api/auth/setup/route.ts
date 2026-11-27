import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { hashPassword, randomId } from "@/lib/security/crypto";
import { ROLE_PRESETS } from "@/lib/security/rbac";
import { createSessionCookie, hasAnyUsers } from "@/lib/security/auth";
import { verifySameOriginCsrf } from "@/lib/security/csrf";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";

const SetupSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(80),
  email: z.string().trim().email("Invalid email address.").max(160),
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
    key: `auth:setup:${ip}`,
    limit: 5,
    windowMs: 10 * 60 * 1000,
    ipAddress: ip,
    route: "/api/auth/setup",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again later." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  if (hasAnyUsers()) {
    return NextResponse.json(
      { error: "The initial admin account has already been created." },
      { status: 403 },
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = SetupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid input." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const userId = randomId("usr");
  const email = parsed.data.email.toLowerCase();
  const now = Date.now();

  try {
    const insertTx = sqlite.transaction(() => {
      const existing = sqlite.prepare(`SELECT COUNT(*) AS c FROM users`).get() as { c: number };
      if (existing.c > 0) throw new Error("ALREADY_INITIALIZED");

      sqlite
        .prepare(
          `INSERT INTO users (
            id, email, name, password_hash, role_preset, permissions_json,
            totp_enabled, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'admin', ?, 0, 1, ?, ?)`,
        )
        .run(
          userId,
          email,
          parsed.data.name,
          hashPassword(parsed.data.password),
          JSON.stringify(ROLE_PRESETS.admin),
          now,
          now,
        );
    });
    insertTx.immediate();
  } catch (err) {
    if (err instanceof Error && err.message === "ALREADY_INITIALIZED") {
      return NextResponse.json(
        { error: "The initial admin account has already been created." },
        { status: 403 },
      );
    }
    return NextResponse.json({ error: "Initialization failed." }, { status: 500 });
  }

  await createSessionCookie({
    userId,
    mfaVerified: false,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
  });

  writeSecurityLog({
    severity: "info",
    category: "auth",
    action: "auth.admin.bootstrapped",
    actorId: userId,
    actorEmail: email,
    ipAddress: ip,
    userAgent: req.headers.get("user-agent"),
    resourceType: "user",
    resourceId: userId,
  });

  return NextResponse.json({ ok: true, next: "/totp-setup" });
}
