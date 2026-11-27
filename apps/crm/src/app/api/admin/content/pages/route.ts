import { NextResponse } from "next/server";
import { z } from "zod";
import { extractPageFieldEntries } from "@crnweb/sdk";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "pages", "read"),
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(`SELECT key, draft_value, published_value, updated_at FROM content_fields`)
    .all() as Array<{
    key: string;
    draft_value: string;
    published_value: string;
    updated_at: number;
  }>;

  const byKey = new Map(rows.map((r) => [r.key, r]));
  const pages = Object.entries(cmsConfig.pages).map(([pageSlug, page]) => ({
    slug: pageSlug,
    label: page.label,
    path: page.path ?? `/${pageSlug}`,
    description: page.description ?? "",
    fields: Object.entries(page.fields).map(([fieldKey, def]) => {
      const fullKey = `${pageSlug}.${fieldKey}`;
      const row = byKey.get(fullKey);
      const fallback = def.default !== undefined ? String(def.default) : "";
      const draftValue = row?.draft_value ?? fallback;
      const publishedValue = row?.published_value ?? fallback;
      return {
        key: fullKey,
        fieldKey,
        def,
        draftValue,
        publishedValue,
        isDirty: draftValue !== publishedValue,
        updatedAt: row?.updated_at ?? null,
      };
    }),
  }));

  return NextResponse.json({ pages });
}

const SaveFieldsSchema = z.object({
  updates: z
    .array(
      z.object({
        key: z.string().min(1),
        value: z.string().max(20_000),
      }),
    )
    .min(1),
});

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "pages", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = SaveFieldsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid field updates." }, { status: 400 });
  }

  const allowedKeys = new Set(extractPageFieldEntries(cmsConfig).map((e) => e.key));
  const { sqlite } = getDb();
  const now = Date.now();
  const beforeMap: Record<string, string> = {};
  const afterMap: Record<string, string> = {};

  const tx = sqlite.transaction(() => {
    const getStmt = sqlite.prepare(`SELECT draft_value FROM content_fields WHERE key = ?`);
    const upsertStmt = sqlite.prepare(`
      INSERT INTO content_fields (key, draft_value, published_value, updated_by, updated_at)
      VALUES (?, ?, '', ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        draft_value = excluded.draft_value,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `);

    for (const u of parsed.data.updates) {
      if (!allowedKeys.has(u.key)) continue;
      const cur = getStmt.get(u.key) as { draft_value: string } | undefined;
      if (cur?.draft_value === u.value) continue;
      beforeMap[u.key] = cur?.draft_value ?? "";
      afterMap[u.key] = u.value;
      upsertStmt.run(u.key, u.value, auth.session.user.id, now);
    }
  });
  tx();

  if (Object.keys(afterMap).length > 0) {
    writeSecurityLog({
      severity: "info",
      category: "content",
      action: "content.pages.draft_saved",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: getClientIp(req.headers),
      resourceType: "content_fields",
      before: beforeMap,
      after: afterMap,
    });
  }

  return NextResponse.json({ ok: true, updatedCount: Object.keys(afterMap).length });
}
