import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { encryptSecret } from "@/lib/security/crypto";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const row = sqlite
    .prepare(
      `SELECT property_id AS propertyId, measurement_id AS measurementId,
              service_account_enc IS NOT NULL AS hasServiceAccount,
              enabled, cache_ttl_minutes AS cacheTtlMinutes, updated_at AS updatedAt
       FROM ga4_config WHERE id = 1 LIMIT 1`,
    )
    .get() as
    | {
        propertyId: string;
        measurementId: string;
        hasServiceAccount: number;
        enabled: number;
        cacheTtlMinutes: number;
        updatedAt: number;
      }
    | undefined;

  return NextResponse.json({
    config: row
      ? {
          propertyId: row.propertyId,
          measurementId: row.measurementId,
          hasServiceAccount: Boolean(row.hasServiceAccount),
          enabled: Boolean(row.enabled),
          cacheTtlMinutes: row.cacheTtlMinutes,
          updatedAt: row.updatedAt,
        }
      : {
          propertyId: "",
          measurementId: "",
          hasServiceAccount: false,
          enabled: false,
          cacheTtlMinutes: 30,
          updatedAt: null,
        },
  });
}

const SaveGa4Schema = z.object({
  propertyId: z.string().trim().max(40),
  measurementId: z.string().trim().max(40),
  serviceAccountJson: z.string().optional(),
  enabled: z.boolean(),
  cacheTtlMinutes: z.number().int().min(5).max(240).default(30),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = SaveGa4Schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid GA4 configuration." }, { status: 400 });
  }

  let encryptedSa: string | null = null;
  if (parsed.data.serviceAccountJson && parsed.data.serviceAccountJson.trim() !== "") {
    try {
      const json = JSON.parse(parsed.data.serviceAccountJson) as {
        client_email?: string;
        private_key?: string;
      };
      if (!json.client_email || !json.private_key) {
        return NextResponse.json(
          { error: "Service Account JSON must contain client_email and private_key." },
          { status: 400 },
        );
      }
      encryptedSa = encryptSecret(
        JSON.stringify({
          client_email: json.client_email,
          private_key: json.private_key,
        }),
      );
    } catch {
      return NextResponse.json(
        { error: "Service Account JSON is not valid JSON." },
        { status: 400 },
      );
    }
  }

  const { sqlite } = getDb();
  const existing = sqlite
    .prepare(`SELECT service_account_enc FROM ga4_config WHERE id = 1`)
    .get() as { service_account_enc: string | null } | undefined;

  const finalEnc = encryptedSa ?? existing?.service_account_enc ?? null;
  const now = Date.now();

  sqlite
    .prepare(
      `INSERT INTO ga4_config (id, property_id, measurement_id, service_account_enc, enabled, cache_ttl_minutes, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         property_id = excluded.property_id,
         measurement_id = excluded.measurement_id,
         service_account_enc = excluded.service_account_enc,
         enabled = excluded.enabled,
         cache_ttl_minutes = excluded.cache_ttl_minutes,
         updated_at = excluded.updated_at`,
    )
    .run(
      parsed.data.propertyId,
      parsed.data.measurementId,
      finalEnc,
      parsed.data.enabled ? 1 : 0,
      parsed.data.cacheTtlMinutes,
      now,
    );

  // Clear GA4 cache on config change
  sqlite.prepare(`DELETE FROM ga4_cache`).run();

  writeSecurityLog({
    severity: "info",
    category: "security",
    action: "settings.ga4.updated",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    metadata: {
      propertyId: parsed.data.propertyId,
      enabled: parsed.data.enabled,
      updatedCredentials: Boolean(encryptedSa),
    },
  });

  return NextResponse.json({ ok: true });
}
