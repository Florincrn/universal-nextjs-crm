import type Database from "better-sqlite3";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import { hmacSha256Hex, randomId } from "@/lib/security/crypto";
import { writeSecurityLog } from "@/lib/security/audit";
import { isSafeOutboundWebhookUrl } from "@/lib/security/url-guard";

export interface LiveSnapshot {
  version: number;
  publishedAt: number;
  brand: typeof cmsConfig.brand;
  pages: Record<string, Record<string, string>>;
  collections: Record<
    string,
    Array<{ id: string; slug: string; sortOrder: number; data: Record<string, unknown> }>
  >;
}

export interface PendingChange {
  kind: "field" | "collection";
  key: string;
  label: string;
  before: string;
  after: string;
}

export function getPendingChanges(sqliteOverride?: Database.Database): PendingChange[] {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const changes: PendingChange[] = [];

  const fields = sqlite
    .prepare(
      `SELECT key, draft_value, published_value FROM content_fields WHERE draft_value != published_value ORDER BY key ASC`,
    )
    .all() as Array<{ key: string; draft_value: string; published_value: string }>;

  for (const f of fields) {
    changes.push({
      kind: "field",
      key: f.key,
      label: f.key,
      before: f.published_value,
      after: f.draft_value,
    });
  }

  const items = sqlite
    .prepare(
      `SELECT id, collection_slug, slug, status, draft_data_json, published_data_json
       FROM collection_items
       WHERE status = 'draft'
          OR (status = 'published' AND (published_data_json IS NULL OR draft_data_json != published_data_json))
       ORDER BY collection_slug ASC, sort_order ASC`,
    )
    .all() as Array<{
    id: string;
    collection_slug: string;
    slug: string;
    status: string;
    draft_data_json: string;
    published_data_json: string | null;
  }>;

  for (const item of items) {
    changes.push({
      kind: "collection",
      key: `${item.collection_slug}:${item.slug}`,
      label: `${item.collection_slug} / ${item.slug}`,
      before: item.published_data_json ?? "(new)",
      after: item.draft_data_json,
    });
  }

  return changes;
}

export function buildPublishedSnapshot(
  sqlite: Database.Database,
  version: number,
  publishedAt: number,
): LiveSnapshot {
  const pages: Record<string, Record<string, string>> = {};
  const fields = sqlite
    .prepare(`SELECT key, published_value FROM content_fields ORDER BY key ASC`)
    .all() as Array<{ key: string; published_value: string }>;

  for (const f of fields) {
    const dot = f.key.indexOf(".");
    if (dot === -1) continue;
    const pageSlug = f.key.slice(0, dot);
    const fieldKey = f.key.slice(dot + 1);
    pages[pageSlug] ??= {};
    pages[pageSlug][fieldKey] = f.published_value;
  }

  const collections: LiveSnapshot["collections"] = {};
  for (const slug of Object.keys(cmsConfig.collections)) {
    collections[slug] = [];
  }

  const items = sqlite
    .prepare(
      `SELECT id, collection_slug, slug, sort_order, published_data_json
       FROM collection_items
       WHERE status = 'published' AND published_data_json IS NOT NULL
       ORDER BY collection_slug ASC, sort_order ASC`,
    )
    .all() as Array<{
    id: string;
    collection_slug: string;
    slug: string;
    sort_order: number;
    published_data_json: string;
  }>;

  for (const item of items) {
    collections[item.collection_slug] ??= [];
    try {
      collections[item.collection_slug].push({
        id: item.id,
        slug: item.slug,
        sortOrder: item.sort_order,
        data: JSON.parse(item.published_data_json) as Record<string, unknown>,
      });
    } catch {
      // Skip corrupted JSON
    }
  }

  return {
    version,
    publishedAt,
    brand: cmsConfig.brand,
    pages,
    collections,
  };
}

export function getLatestPublishedSnapshot(sqliteOverride?: Database.Database): LiveSnapshot {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const latest = sqlite
    .prepare(`SELECT snapshot_json FROM publish_snapshots ORDER BY version_number DESC LIMIT 1`)
    .get() as { snapshot_json: string } | undefined;

  if (latest) {
    return JSON.parse(latest.snapshot_json) as LiveSnapshot;
  }
  return buildPublishedSnapshot(sqlite, 0, Date.now());
}

async function triggerRevalidateWebhook(version: number): Promise<{
  status: "ok" | "failed" | "skipped";
  note: string;
}> {
  const url = process.env.CLIENT_REVALIDATE_URL?.trim();
  const secret = process.env.CLIENT_REVALIDATE_SECRET?.trim();
  if (!url) {
    return { status: "skipped", note: "CLIENT_REVALIDATE_URL not configured" };
  }
  if (!isSafeOutboundWebhookUrl(url)) {
    return { status: "failed", note: "CLIENT_REVALIDATE_URL blocked (SSRF guard)" };
  }

  const body = JSON.stringify({
    event: "cms.published",
    version,
    tags: ["cms-snapshot"],
    timestamp: Date.now(),
  });
  const signature = secret ? hmacSha256Hex(secret, body) : "";

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(signature ? { "X-CRN-Signature": `sha256=${signature}` } : {}),
      },
      body,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      return { status: "failed", note: `HTTP ${res.status}` };
    }
    return { status: "ok", note: `Revalidated v${version}` };
  } catch (err) {
    return {
      status: "failed",
      note: err instanceof Error ? err.message.slice(0, 120) : "Network error",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function publishAllDrafts(
  actor: { id: string | null; email: string | null; ipAddress?: string | null },
  sqliteOverride?: Database.Database,
): Promise<{
  snapshotId: string;
  versionNumber: number;
  changesCount: number;
  revalidateStatus: string;
  revalidateNote: string;
}> {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const now = Date.now();

  const txResult = sqlite
    .transaction(() => {
      const pending = getPendingChanges(sqlite);
      const maxRow = sqlite
        .prepare(`SELECT COALESCE(MAX(version_number), 0) AS v FROM publish_snapshots`)
        .get() as { v: number };
      const nextVersion = maxRow.v + 1;

      sqlite
        .prepare(
          `UPDATE content_fields SET published_value = draft_value, updated_at = ? WHERE draft_value != published_value`,
        )
        .run(now);

      sqlite
        .prepare(
          `UPDATE collection_items
         SET published_data_json = draft_data_json, status = 'published', updated_at = ?
         WHERE status = 'draft' OR (status = 'published' AND (published_data_json IS NULL OR draft_data_json != published_data_json))`,
        )
        .run(now);

      const snapshot = buildPublishedSnapshot(sqlite, nextVersion, now);
      const snapshotId = randomId("snap");

      sqlite
        .prepare(
          `INSERT INTO publish_snapshots (
          id, version_number, snapshot_json, diff_summary_json,
          published_by, published_at, revalidate_status
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
        )
        .run(
          snapshotId,
          nextVersion,
          JSON.stringify(snapshot),
          JSON.stringify({ count: pending.length, keys: pending.map((p) => p.key) }),
          actor.id,
          now,
        );

      return { snapshotId, versionNumber: nextVersion, changesCount: pending.length };
    })
    .immediate();

  const reval = sqliteOverride
    ? { status: "skipped" as const, note: "test-mode" }
    : await triggerRevalidateWebhook(txResult.versionNumber);

  sqlite
    .prepare(`UPDATE publish_snapshots SET revalidate_status = ?, revalidate_note = ? WHERE id = ?`)
    .run(reval.status, reval.note, txResult.snapshotId);

  writeSecurityLog(
    {
      severity: "info",
      category: "publish",
      action: "content.published",
      actorId: actor.id,
      actorEmail: actor.email,
      ipAddress: actor.ipAddress ?? null,
      resourceType: "publish_snapshot",
      resourceId: txResult.snapshotId,
      metadata: {
        versionNumber: txResult.versionNumber,
        changesCount: txResult.changesCount,
        revalidateStatus: reval.status,
      },
    },
    sqliteOverride,
  );

  return {
    ...txResult,
    revalidateStatus: reval.status,
    revalidateNote: reval.note,
  };
}

export async function rollbackToVersion(
  targetVersion: number,
  actor: { id: string | null; email: string | null; ipAddress?: string | null },
  sqliteOverride?: Database.Database,
): Promise<{ versionNumber: number; restoredFrom: number; revalidateStatus: string }> {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const now = Date.now();

  const row = sqlite
    .prepare(`SELECT snapshot_json FROM publish_snapshots WHERE version_number = ? LIMIT 1`)
    .get(targetVersion) as { snapshot_json: string } | undefined;

  if (!row) {
    throw new Error(`Version v${targetVersion} does not exist.`);
  }

  const targetSnapshot = JSON.parse(row.snapshot_json) as LiveSnapshot;

  const txResult = sqlite
    .transaction(() => {
      const upsertField = sqlite.prepare(`
      INSERT INTO content_fields (key, draft_value, published_value, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET
        draft_value = excluded.draft_value,
        published_value = excluded.published_value,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
    `);

      for (const [pageSlug, pageFields] of Object.entries(targetSnapshot.pages)) {
        for (const [fieldKey, val] of Object.entries(pageFields)) {
          upsertField.run(`${pageSlug}.${fieldKey}`, val, val, actor.id, now);
        }
      }

      // Restore published collections from snapshot
      sqlite.prepare(`DELETE FROM collection_items`).run();
      const insItem = sqlite.prepare(`
      INSERT INTO collection_items (
        id, collection_slug, slug, sort_order, status,
        draft_data_json, published_data_json, updated_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'published', ?, ?, ?, ?, ?)
    `);

      for (const [colSlug, items] of Object.entries(targetSnapshot.collections)) {
        for (const item of items) {
          const json = JSON.stringify(item.data);
          insItem.run(item.id, colSlug, item.slug, item.sortOrder, json, json, actor.id, now, now);
        }
      }

      const maxRow = sqlite
        .prepare(`SELECT COALESCE(MAX(version_number), 0) AS v FROM publish_snapshots`)
        .get() as { v: number };
      const nextVersion = maxRow.v + 1;
      const newSnapshot = buildPublishedSnapshot(sqlite, nextVersion, now);
      const snapshotId = randomId("snap");

      sqlite
        .prepare(
          `INSERT INTO publish_snapshots (
          id, version_number, snapshot_json, diff_summary_json,
          published_by, published_at, revalidate_status
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending')`,
        )
        .run(
          snapshotId,
          nextVersion,
          JSON.stringify(newSnapshot),
          JSON.stringify({ rollbackFrom: targetVersion }),
          actor.id,
          now,
        );

      return { snapshotId, versionNumber: nextVersion };
    })
    .immediate();

  const reval = sqliteOverride
    ? { status: "skipped" as const, note: "test-mode" }
    : await triggerRevalidateWebhook(txResult.versionNumber);

  sqlite
    .prepare(`UPDATE publish_snapshots SET revalidate_status = ?, revalidate_note = ? WHERE id = ?`)
    .run(reval.status, reval.note, txResult.snapshotId);

  writeSecurityLog(
    {
      severity: "warning",
      category: "publish",
      action: "content.rollback",
      actorId: actor.id,
      actorEmail: actor.email,
      ipAddress: actor.ipAddress ?? null,
      resourceType: "publish_snapshot",
      resourceId: txResult.snapshotId,
      metadata: {
        restoredFrom: targetVersion,
        newVersion: txResult.versionNumber,
      },
    },
    sqliteOverride,
  );

  return {
    versionNumber: txResult.versionNumber,
    restoredFrom: targetVersion,
    revalidateStatus: reval.status,
  };
}
