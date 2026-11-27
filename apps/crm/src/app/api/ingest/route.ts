import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb, maybePruneAnalyticsRetention } from "@/db";
import { getCookielessSessionSecret, hmacSha256Hex } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import {
  buildPublicCorsHeaders,
  isOriginAllowedForPublicPost,
  parseUserAgent,
  readJsonWithLimit,
} from "@/lib/security/cors";

const MAX_INGEST_BYTES = 64 * 1024;

const SingleEventSchema = z.object({
  eventType: z.enum(["pageview", "click", "form_start", "form_submit", "custom"]),
  path: z.string().min(1).max(300),
  target: z.string().max(120).optional().default(""),
  meta: z.record(z.string(), z.unknown()).optional(),
  referrer: z.string().max(300).optional().default(""),
  utmSource: z.string().max(100).optional().default(""),
  utmMedium: z.string().max(100).optional().default(""),
  utmCampaign: z.string().max(120).optional().default(""),
  ts: z.number().int().optional(),
});

const IngestPayloadSchema = z.union([
  SingleEventSchema,
  z.object({ events: z.array(SingleEventSchema).min(1).max(50) }),
]);

/**
 * Generates a daily-rotating cookieless anonymous session hash (GDPR-safe).
 * Plaintext IP is never stored in analytics_events.
 */
export function buildCookielessSessionId(ip: string, ua: string, origin: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const secret = `${getCookielessSessionSecret()}:${day}`;
  return hmacSha256Hex(secret, `${ip}|${ua}|${origin}`).slice(0, 24);
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: buildPublicCorsHeaders(req) });
}

export async function POST(req: Request) {
  const headers = buildPublicCorsHeaders(req);
  if (!isOriginAllowedForPublicPost(req)) {
    return NextResponse.json({ error: "Origin not allowed" }, { status: 403, headers });
  }

  const ip = getClientIp(req.headers);
  const ua = req.headers.get("user-agent") ?? "";
  const origin = req.headers.get("origin") ?? "direct";

  // Ignore obvious bots
  if (/bot|crawler|spider|headless/i.test(ua)) {
    return NextResponse.json({ ok: true, ignored: true }, { headers });
  }

  const rl = checkRateLimit({
    key: `ingest:${ip}`,
    limit: 180,
    windowMs: 60 * 1000,
    ipAddress: ip,
    route: "/api/ingest",
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit" },
      { status: 429, headers: { ...headers, "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const raw = await readJsonWithLimit(req, MAX_INGEST_BYTES);
  if (!raw.ok) {
    return NextResponse.json({ error: raw.error }, { status: raw.status, headers });
  }

  const parsed = IngestPayloadSchema.safeParse(raw.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400, headers });
  }

  const events = "events" in parsed.data ? parsed.data.events : [parsed.data];
  const sessionId = buildCookielessSessionId(ip, ua, origin);
  const { deviceType, browser, os } = parseUserAgent(ua);
  const now = Date.now();

  const { sqlite } = getDb();
  maybePruneAnalyticsRetention(sqlite);
  const stmt = sqlite.prepare(`
    INSERT INTO analytics_events (
      session_id, event_type, path, target, meta_json,
      referrer, utm_source, utm_medium, utm_campaign,
      device_type, browser, os, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = sqlite.transaction(() => {
    for (const ev of events) {
      const ts = ev.ts && Math.abs(now - ev.ts) < 24 * 60 * 60 * 1000 ? ev.ts : now;
      stmt.run(
        sessionId,
        ev.eventType,
        ev.path,
        ev.target,
        JSON.stringify(ev.meta ?? {}),
        ev.referrer,
        ev.utmSource,
        ev.utmMedium,
        ev.utmCampaign,
        deviceType,
        browser,
        os,
        ts,
      );
    }
  });
  tx();

  return NextResponse.json({ ok: true, count: events.length }, { headers });
}
