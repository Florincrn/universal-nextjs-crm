import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";
import { csvCell } from "@/lib/security/csv";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "leads", "read"),
  });
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const status = url.searchParams.get("status") ?? "";
  const formSlug = url.searchParams.get("formSlug") ?? "";
  const leadId = url.searchParams.get("journeyFor");

  const { sqlite } = getDb();

  if (leadId) {
    const lead = sqlite.prepare(`SELECT session_id FROM leads WHERE id = ? LIMIT 1`).get(leadId) as
      { session_id: string | null } | undefined;

    const journey = lead?.session_id
      ? sqlite
          .prepare(
            `SELECT id, event_type AS eventType, path, target, utm_source AS utmSource,
                    device_type AS deviceType, created_at AS createdAt
             FROM analytics_events
             WHERE session_id = ?
             ORDER BY created_at ASC
             LIMIT 100`,
          )
          .all(lead.session_id)
      : [];
    return NextResponse.json({ journey });
  }

  const where: string[] = [];
  const params: unknown[] = [];
  if (status) {
    where.push("status = ?");
    params.push(status);
  }
  if (formSlug) {
    where.push("form_slug = ?");
    params.push(formSlug);
  }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const rows = sqlite
    .prepare(
      `SELECT id, form_slug AS formSlug, status, data_json AS dataJson,
              session_id AS sessionId, source_path AS sourcePath,
              utm_source AS utmSource, utm_medium AS utmMedium, utm_campaign AS utmCampaign,
              notes, created_at AS createdAt, updated_at AS updatedAt
       FROM leads ${clause}
       ORDER BY created_at DESC
       LIMIT 200`,
    )
    .all(...params) as Array<{
    id: string;
    formSlug: string;
    status: string;
    dataJson: string;
    sessionId: string | null;
    sourcePath: string;
    utmSource: string;
    utmMedium: string;
    utmCampaign: string;
    notes: string;
    createdAt: number;
    updatedAt: number;
  }>;

  if (url.searchParams.get("format") === "csv") {
    const lines = [
      "id,form_slug,status,source_path,utm_source,utm_campaign,created_at,data",
      ...rows.map((r) =>
        [
          csvCell(r.id),
          csvCell(r.formSlug),
          csvCell(r.status),
          csvCell(r.sourcePath),
          csvCell(r.utmSource),
          csvCell(r.utmCampaign),
          csvCell(new Date(r.createdAt).toISOString()),
          csvCell(r.dataJson),
        ].join(","),
      ),
    ];
    writeSecurityLog({
      severity: "info",
      category: "lead",
      action: "leads.exported",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: getClientIp(req.headers),
      metadata: { count: rows.length },
    });
    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="leads-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({
    leads: rows.map((r) => {
      let data: Record<string, string> = {};
      try {
        data = JSON.parse(r.dataJson) as Record<string, string>;
      } catch {
        data = {};
      }
      return { ...r, data };
    }),
  });
}

const PatchLeadSchema = z.object({
  id: z.string().min(1),
  status: z.enum(["new", "contacted", "qualified", "won", "lost", "spam"]).optional(),
  notes: z.string().max(4000).optional(),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "leads", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = PatchLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid lead data." }, { status: 400 });
  }

  const { sqlite } = getDb();
  const existing = sqlite
    .prepare(`SELECT status, notes FROM leads WHERE id = ? LIMIT 1`)
    .get(parsed.data.id) as { status: string; notes: string } | undefined;

  if (!existing) {
    return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  }

  const nextStatus = parsed.data.status ?? existing.status;
  const nextNotes = parsed.data.notes ?? existing.notes;
  sqlite
    .prepare(`UPDATE leads SET status = ?, notes = ?, updated_at = ? WHERE id = ?`)
    .run(nextStatus, nextNotes, Date.now(), parsed.data.id);

  writeSecurityLog({
    severity: "info",
    category: "lead",
    action: "lead.updated",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "lead",
    resourceId: parsed.data.id,
    before: { status: existing.status },
    after: { status: nextStatus },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "leads", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const info = sqlite.prepare(`DELETE FROM leads WHERE id = ?`).run(id);
  if (info.changes === 0) {
    return NextResponse.json({ error: "Lead not found." }, { status: 404 });
  }

  writeSecurityLog({
    severity: "warning",
    category: "lead",
    action: "lead.gdpr_deleted",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "lead",
    resourceId: id,
  });

  return NextResponse.json({ ok: true });
}
