import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import { randomId } from "@/lib/security/crypto";
import { evaluateFunnel, type FunnelStep } from "@/lib/analytics/funnel-engine";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";
import { parseIntParam } from "@/lib/security/cors";

const StepSchema = z.object({
  id: z.string().min(1),
  label: z.string().trim().min(1).max(80),
  eventType: z.enum(["pageview", "click", "form_start", "form_submit", "custom"]),
  path: z.string().max(200).optional(),
  target: z.string().max(120).optional(),
});

const CreateFunnelSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(240).optional().default(""),
  windowHours: z.number().int().min(1).max(720).default(24),
  isPrimary: z.boolean().optional().default(false),
  steps: z.array(StepSchema).min(2, "A funnel requires at least 2 steps.").max(8),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "funnels", "read"),
  });
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const days = parseIntParam(url.searchParams.get("days"), 30, 1, 365);
  const selectedId = url.searchParams.get("id");
  const utmSource = url.searchParams.get("utmSource") || undefined;
  const deviceType = url.searchParams.get("deviceType") || undefined;

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, name, description, steps_json AS stepsJson, window_hours AS windowHours,
              is_primary AS isPrimary, created_at AS createdAt
       FROM funnels ORDER BY is_primary DESC, created_at DESC`,
    )
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    stepsJson: string;
    windowHours: number;
    isPrimary: number;
    createdAt: number;
  }>;

  const list = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    steps: JSON.parse(r.stepsJson) as FunnelStep[],
    windowHours: r.windowHours,
    isPrimary: Boolean(r.isPrimary),
    createdAt: r.createdAt,
  }));

  const active = (selectedId ? list.find((f) => f.id === selectedId) : list[0]) ?? null;
  const toMs = Date.now();
  const fromMs = toMs - days * 24 * 60 * 60 * 1000;

  const evaluation = active
    ? evaluateFunnel(active.steps, {
        fromMs,
        toMs,
        windowHours: active.windowHours,
        utmSource,
        deviceType,
      })
    : null;

  const detectedEvents = sqlite
    .prepare(
      `SELECT DISTINCT event_type AS eventType, path, target
       FROM analytics_events
       WHERE created_at >= ?
       ORDER BY event_type ASC, target ASC
       LIMIT 80`,
    )
    .all(fromMs);

  return NextResponse.json({
    funnels: list,
    activeFunnel: active,
    evaluation,
    detectedEvents,
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "funnels", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = CreateFunnelSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid funnel configuration." },
      { status: 400 },
    );
  }

  const { sqlite } = getDb();
  const now = Date.now();
  const id = parsed.data.id || randomId("fnl");

  const tx = sqlite.transaction(() => {
    if (parsed.data.isPrimary) {
      sqlite.prepare(`UPDATE funnels SET is_primary = 0`).run();
    }
    sqlite
      .prepare(
        `INSERT INTO funnels (id, name, description, steps_json, window_hours, is_primary, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           description = excluded.description,
           steps_json = excluded.steps_json,
           window_hours = excluded.window_hours,
           is_primary = excluded.is_primary,
           updated_at = excluded.updated_at`,
      )
      .run(
        id,
        parsed.data.name,
        parsed.data.description,
        JSON.stringify(parsed.data.steps),
        parsed.data.windowHours,
        parsed.data.isPrimary ? 1 : 0,
        auth.session.user.id,
        now,
        now,
      );
  });
  tx();

  writeSecurityLog({
    severity: "info",
    category: "content",
    action: "funnel.saved",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "funnel",
    resourceId: id,
    metadata: { name: parsed.data.name, steps: parsed.data.steps.length },
  });

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "funnels", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const info = sqlite.prepare(`DELETE FROM funnels WHERE id = ?`).run(id);
  if (info.changes === 0) {
    return NextResponse.json({ error: "Funnel not found." }, { status: 404 });
  }
  writeSecurityLog({
    severity: "warning",
    category: "content",
    action: "funnel.deleted",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "funnel",
    resourceId: id,
  });
  return NextResponse.json({ ok: true });
}
