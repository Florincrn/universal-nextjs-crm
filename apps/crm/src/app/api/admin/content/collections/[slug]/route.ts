import { NextResponse } from "next/server";
import { z } from "zod";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import { randomId } from "@/lib/security/crypto";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

function getCollectionDef(slug: string) {
  const cols = cmsConfig.collections as Record<
    string,
    (typeof cmsConfig.collections)[keyof typeof cmsConfig.collections]
  >;
  return cols[slug] ?? null;
}

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 64) || `item-${Date.now().toString(36)}`
  );
}

export async function GET(req: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "collections", "read"),
  });
  if ("error" in auth) return auth.error;

  const { slug } = await context.params;
  const def = getCollectionDef(slug);
  if (!def) {
    return NextResponse.json({ error: "Collection not found." }, { status: 404 });
  }

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, slug, sort_order AS sortOrder, status,
              draft_data_json AS draftDataJson, published_data_json AS publishedDataJson,
              updated_at AS updatedAt
       FROM collection_items
       WHERE collection_slug = ?
       ORDER BY sort_order ASC, created_at ASC`,
    )
    .all(slug) as Array<{
    id: string;
    slug: string;
    sortOrder: number;
    status: string;
    draftDataJson: string;
    publishedDataJson: string | null;
    updatedAt: number;
  }>;

  return NextResponse.json({
    slug,
    def,
    items: rows.map((r) => ({
      id: r.id,
      slug: r.slug,
      sortOrder: r.sortOrder,
      status: r.status,
      data: JSON.parse(r.draftDataJson) as Record<string, unknown>,
      isDirty: r.status === "draft" || r.draftDataJson !== r.publishedDataJson,
      updatedAt: r.updatedAt,
    })),
  });
}

const UpsertItemSchema = z.object({
  id: z.string().optional(),
  slug: z.string().trim().max(80).optional(),
  status: z.enum(["draft", "published", "archived"]).optional(),
  data: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
});

export async function POST(req: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "collections", "write"),
  });
  if ("error" in auth) return auth.error;

  const { slug } = await context.params;
  const def = getCollectionDef(slug);
  if (!def) {
    return NextResponse.json({ error: "Collection not found." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const parsed = UpsertItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid item data." }, { status: 400 });
  }

  // Whitelist fields defined in cms.config.ts
  const cleanData: Record<string, string | number | boolean> = {};
  for (const [fieldKey, fieldDef] of Object.entries(def.fields)) {
    const val = parsed.data.data[fieldKey];
    if (fieldDef.required && (val === undefined || String(val).trim() === "")) {
      return NextResponse.json(
        { error: `Field "${fieldDef.label}" is required.` },
        { status: 400 },
      );
    }
    if (val !== undefined) {
      cleanData[fieldKey] = val;
    } else if (fieldDef.default !== undefined) {
      cleanData[fieldKey] = fieldDef.default;
    }
  }

  const { sqlite } = getDb();
  const now = Date.now();
  const firstTextVal = String(Object.values(cleanData)[0] ?? "item");
  const itemSlug = slugify(parsed.data.slug || firstTextVal);

  if (parsed.data.id) {
    const existing = sqlite
      .prepare(
        `SELECT id, draft_data_json, status FROM collection_items WHERE id = ? AND collection_slug = ?`,
      )
      .get(parsed.data.id, slug) as
      { id: string; draft_data_json: string; status: string } | undefined;

    if (!existing) {
      return NextResponse.json({ error: "Item not found." }, { status: 404 });
    }

    const nextStatus = parsed.data.status ?? existing.status;
    sqlite
      .prepare(
        `UPDATE collection_items
         SET slug = ?, status = ?, draft_data_json = ?, updated_by = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(itemSlug, nextStatus, JSON.stringify(cleanData), auth.session.user.id, now, existing.id);

    writeSecurityLog({
      severity: "info",
      category: "content",
      action: "content.collection.updated",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: getClientIp(req.headers),
      resourceType: slug,
      resourceId: existing.id,
      before: JSON.parse(existing.draft_data_json),
      after: cleanData,
    });

    return NextResponse.json({ ok: true, id: existing.id });
  }

  const maxOrder = sqlite
    .prepare(
      `SELECT COALESCE(MAX(sort_order), -1) AS m FROM collection_items WHERE collection_slug = ?`,
    )
    .get(slug) as { m: number };

  const id = randomId("itm");
  const uniqueSlug = `${itemSlug}-${id.slice(-4)}`;

  sqlite
    .prepare(
      `INSERT INTO collection_items (
        id, collection_slug, slug, sort_order, status,
        draft_data_json, updated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, ?)`,
    )
    .run(
      id,
      slug,
      uniqueSlug,
      maxOrder.m + 1,
      JSON.stringify(cleanData),
      auth.session.user.id,
      now,
      now,
    );

  writeSecurityLog({
    severity: "info",
    category: "content",
    action: "content.collection.created",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: slug,
    resourceId: id,
    after: cleanData,
  });

  return NextResponse.json({ ok: true, id });
}

const ReorderSchema = z.object({
  orderedIds: z.array(z.string().min(1)).min(1),
});

export async function PATCH(req: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "collections", "write"),
  });
  if ("error" in auth) return auth.error;

  const { slug } = await context.params;
  if (!getCollectionDef(slug)) {
    return NextResponse.json({ error: "Collection not found." }, { status: 404 });
  }
  const body = await req.json().catch(() => null);
  const parsed = ReorderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid sort order list." }, { status: 400 });
  }

  const { sqlite } = getDb();
  const now = Date.now();
  const tx = sqlite.transaction(() => {
    const stmt = sqlite.prepare(
      `UPDATE collection_items SET sort_order = ?, updated_at = ? WHERE id = ? AND collection_slug = ?`,
    );
    parsed.data.orderedIds.forEach((id, idx) => {
      stmt.run(idx, now, id, slug);
    });
  });
  tx();

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, context: { params: Promise<{ slug: string }> }) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "collections", "write"),
  });
  if ("error" in auth) return auth.error;

  const { slug } = await context.params;
  if (!getCollectionDef(slug)) {
    return NextResponse.json({ error: "Collection not found." }, { status: 404 });
  }
  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const info = sqlite
    .prepare(`DELETE FROM collection_items WHERE id = ? AND collection_slug = ?`)
    .run(id, slug);
  if (info.changes === 0) {
    return NextResponse.json({ error: "Item not found." }, { status: 404 });
  }

  writeSecurityLog({
    severity: "warning",
    category: "content",
    action: "content.collection.deleted",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: slug,
    resourceId: id,
  });

  return NextResponse.json({ ok: true });
}
