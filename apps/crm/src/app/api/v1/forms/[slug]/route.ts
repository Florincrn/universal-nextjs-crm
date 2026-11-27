import { NextResponse } from "next/server";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import { randomId } from "@/lib/security/crypto";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { writeSecurityLog } from "@/lib/security/audit";
import {
  buildPublicCorsHeaders,
  isOriginAllowedForPublicPost,
  parseUserAgent,
  readJsonWithLimit,
} from "@/lib/security/cors";
import { buildCookielessSessionId } from "@/app/api/ingest/route";

const MAX_FORM_BYTES = 32 * 1024;

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: buildPublicCorsHeaders(req) });
}

export async function POST(req: Request, context: { params: Promise<{ slug: string }> }) {
  const headers = buildPublicCorsHeaders(req);
  if (!isOriginAllowedForPublicPost(req)) {
    return NextResponse.json({ error: "Origin not allowed." }, { status: 403, headers });
  }

  const { slug } = await context.params;
  const forms = cmsConfig.forms as Record<
    string,
    (typeof cmsConfig.forms)[keyof typeof cmsConfig.forms]
  >;
  const formDef = forms[slug];

  if (!formDef) {
    return NextResponse.json({ error: "Form not found." }, { status: 404, headers });
  }

  const ip = getClientIp(req.headers);
  const ua = req.headers.get("user-agent") ?? "";
  const origin = req.headers.get("origin") ?? "direct";

  const rl = checkRateLimit({
    key: `forms:${slug}:${ip}`,
    limit: 10,
    windowMs: 10 * 60 * 1000,
    ipAddress: ip,
    route: `/api/v1/forms/${slug}`,
  });
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Please try again later." },
      { status: 429, headers: { ...headers, "Retry-After": String(rl.retryAfterSec) } },
    );
  }

  const raw = await readJsonWithLimit(req, MAX_FORM_BYTES);
  if (!raw.ok) {
    return NextResponse.json({ error: raw.error }, { status: raw.status, headers });
  }

  const body =
    raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : null;
  if (!body) {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400, headers });
  }

  // Honeypot spam trap: silently succeed without saving if filled
  if (typeof body._hp === "string" && body._hp.trim() !== "") {
    return NextResponse.json({ ok: true }, { headers });
  }

  // Whitelist only declared form fields
  const cleanFields: Record<string, string> = {};
  for (const fieldName of formDef.fields) {
    const val = body[fieldName];
    if (val !== undefined && val !== null) {
      cleanFields[fieldName] = String(val).trim().slice(0, 3000);
    }
  }

  if (Object.keys(cleanFields).length === 0) {
    return NextResponse.json(
      { error: "Please fill in at least one field." },
      { status: 400, headers },
    );
  }

  const sessionId = buildCookielessSessionId(ip, ua, origin);
  const sourcePath = typeof body._path === "string" ? body._path.slice(0, 200) : "/";
  const utmSource = typeof body._utmSource === "string" ? body._utmSource.slice(0, 100) : "";
  const utmMedium = typeof body._utmMedium === "string" ? body._utmMedium.slice(0, 100) : "";
  const utmCampaign = typeof body._utmCampaign === "string" ? body._utmCampaign.slice(0, 120) : "";

  const leadId = randomId("lead");
  const now = Date.now();
  const { sqlite } = getDb();

  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(
        `INSERT INTO leads (
          id, form_slug, status, data_json, session_id,
          source_path, utm_source, utm_medium, utm_campaign,
          notes, created_at, updated_at
        ) VALUES (?, ?, 'new', ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      )
      .run(
        leadId,
        slug,
        JSON.stringify(cleanFields),
        sessionId,
        sourcePath,
        utmSource,
        utmMedium,
        utmCampaign,
        now,
        now,
      );

    // Automatically log form_submit into analytics_events for funnel attribution
    sqlite
      .prepare(
        `INSERT INTO analytics_events (
          session_id, event_type, path, target, meta_json,
          utm_source, utm_medium, utm_campaign, device_type, created_at
        ) VALUES (?, 'form_submit', ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        sessionId,
        sourcePath,
        slug,
        JSON.stringify({ leadId }),
        utmSource,
        utmMedium,
        utmCampaign,
        parseUserAgent(ua).deviceType,
        now,
      );
  });
  tx();

  writeSecurityLog({
    severity: "info",
    category: "lead",
    action: "lead.created",
    ipAddress: ip,
    resourceType: "lead",
    resourceId: leadId,
    metadata: { formSlug: slug, sourcePath, utmSource },
  });

  return NextResponse.json({ ok: true, id: leadId }, { status: 201, headers });
}
