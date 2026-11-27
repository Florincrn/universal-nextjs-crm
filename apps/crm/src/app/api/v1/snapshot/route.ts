import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getLatestPublishedSnapshot } from "@/lib/cms/publish";
import { sha256Hex } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit({
    key: `v1:snapshot:${ip}`,
    limit: 120,
    windowMs: 60 * 1000,
    ipAddress: ip,
    route: "/api/v1/snapshot",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const { sqlite } = getDb();
  // If any active API key with snapshot:read exists, require valid Bearer token
  const activeKeyCount = sqlite
    .prepare(
      `SELECT COUNT(*) AS c FROM api_keys WHERE revoked_at IS NULL AND scopes_json LIKE '%"snapshot:read"%'`,
    )
    .get() as { c: number };

  if (activeKeyCount.c > 0) {
    const authHeader = req.headers.get("authorization") ?? "";
    const token = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7).trim()
      : (req.headers.get("x-crn-key") ?? "").trim();

    if (!token) {
      return NextResponse.json({ error: "API key required" }, { status: 401 });
    }

    const keyRow = sqlite
      .prepare(
        `SELECT id, scopes_json FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL LIMIT 1`,
      )
      .get(sha256Hex(token)) as { id: string; scopes_json: string } | undefined;

    let scopes: string[] = [];
    if (keyRow) {
      try {
        const parsed = JSON.parse(keyRow.scopes_json);
        if (Array.isArray(parsed)) scopes = parsed.map(String);
      } catch {
        scopes = [];
      }
    }

    if (!keyRow || !scopes.includes("snapshot:read")) {
      return NextResponse.json({ error: "Invalid API key" }, { status: 403 });
    }

    sqlite.prepare(`UPDATE api_keys SET last_used_at = ? WHERE id = ?`).run(Date.now(), keyRow.id);
  }

  const snapshot = getLatestPublishedSnapshot(sqlite);
  return NextResponse.json(snapshot, {
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300",
    },
  });
}
