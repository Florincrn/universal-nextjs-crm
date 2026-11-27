import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { randomId, randomToken, sha256Hex } from "@/lib/security/crypto";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const keys = sqlite
    .prepare(
      `SELECT id, name, key_prefix AS keyPrefix, scopes_json AS scopesJson,
              last_used_at AS lastUsedAt, revoked_at AS revokedAt, created_at AS createdAt
       FROM api_keys ORDER BY created_at DESC`,
    )
    .all() as Array<{
    id: string;
    name: string;
    keyPrefix: string;
    scopesJson: string;
    lastUsedAt: number | null;
    revokedAt: number | null;
    createdAt: number;
  }>;

  return NextResponse.json({
    keys: keys.map((k) => ({
      ...k,
      scopes: JSON.parse(k.scopesJson) as string[],
    })),
  });
}

const CreateKeySchema = z.object({
  name: z.string().trim().min(2).max(60),
  scopes: z.array(z.enum(["snapshot:read", "ingest:write", "forms:write"])).min(1),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = CreateKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid API key data." }, { status: 400 });
  }

  const rawKey = `crn_${randomToken(28)}`;
  const keyPrefix = rawKey.slice(0, 12);
  const id = randomId("key");
  const now = Date.now();

  const { sqlite } = getDb();
  sqlite
    .prepare(
      `INSERT INTO api_keys (id, name, key_prefix, key_hash, scopes_json, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      parsed.data.name,
      keyPrefix,
      sha256Hex(rawKey),
      JSON.stringify(parsed.data.scopes),
      auth.session.user.id,
      now,
    );

  writeSecurityLog({
    severity: "info",
    category: "api",
    action: "api.key.created",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "api_key",
    resourceId: id,
    metadata: { name: parsed.data.name, scopes: parsed.data.scopes },
  });

  // Raw key is shown ONCE on creation and never stored in plaintext
  return NextResponse.json(
    { ok: true, id, keyPrefix, rawKey },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canManageSettings,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const info = sqlite
    .prepare(`UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL`)
    .run(Date.now(), id);
  if (info.changes === 0) {
    return NextResponse.json({ error: "API key not found or already revoked." }, { status: 404 });
  }

  writeSecurityLog({
    severity: "warning",
    category: "api",
    action: "api.key.revoked",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "api_key",
    resourceId: id,
  });

  return NextResponse.json({ ok: true });
}
