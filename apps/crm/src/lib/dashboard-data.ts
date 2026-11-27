import { cache } from "react";
import { cmsConfig } from "@cms-config";
import { getDb } from "@/db";
import {
  evaluateFunnel,
  getFirstPartyAnalytics,
  type FunnelEvaluation,
  type FunnelStep,
} from "@/lib/analytics/funnel-engine";
import { getPendingChanges, type PendingChange } from "@/lib/cms/publish";
import { formatDayShort } from "@/lib/utils";
import type { BaseFieldDef } from "@crnweb/sdk";

export interface ShellCounts {
  pendingDrafts: number;
  newLeads: number;
  ga4Enabled: boolean;
  uniqueVisitors30d: number;
  totalLeads: number;
  publishedVersion: number;
  lastPublishedAt: number | null;
  lastPublishedBy: string | null;
  primaryFunnel: {
    name: string;
    conversionPct: number;
    entered: number;
    completed: number;
  } | null;
}

export interface DailyPoint {
  date: string;
  label: string;
  visitors: number;
  interactions: number;
}

export interface RecentLeadPreview {
  id: string;
  name: string;
  subtitle: string;
  formSlug: string;
  status: string;
  createdAt: number;
}

export interface NavShellCounts {
  pendingDrafts: number;
  newLeads: number;
  publishedVersion: number;
}

/**
 * Single-query, React-cache-memoized count helper for the persistent layout shell.
 * Reused inside getDashboardOverview() so `/` does not run duplicate scalar counts.
 */
export const getNavShellCounts = cache((): NavShellCounts => {
  const { sqlite } = getDb();
  const row = sqlite
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM content_fields WHERE draft_value != published_value) +
        (SELECT COUNT(*) FROM collection_items WHERE status = 'draft' OR (published_data_json IS NOT NULL AND draft_data_json != published_data_json)) AS pendingDrafts,
        (SELECT COUNT(*) FROM leads WHERE status = 'new') AS newLeads,
        (SELECT COALESCE(MAX(version_number), 0) FROM publish_snapshots) AS publishedVersion`,
    )
    .get() as NavShellCounts;

  return {
    pendingDrafts: row?.pendingDrafts ?? 0,
    newLeads: row?.newLeads ?? 0,
    publishedVersion: row?.publishedVersion ?? 0,
  };
});

export function getDashboardOverview(): {
  counts: ShellCounts;
  dailySeries: DailyPoint[];
  recentLeads: RecentLeadPreview[];
} {
  const { sqlite } = getDb();
  const nav = getNavShellCounts();
  const now = Date.now();
  const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

  const extra = sqlite
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM leads) AS totalLeads,
        (SELECT COUNT(DISTINCT session_id) FROM analytics_events WHERE created_at >= ?) AS uniqueVisitors30d,
        (SELECT COALESCE((SELECT enabled FROM ga4_config WHERE id = 1), 0)) AS ga4Enabled`,
    )
    .get(thirtyDaysAgo) as {
    totalLeads: number;
    uniqueVisitors30d: number;
    ga4Enabled: number;
  };

  const snapRow = sqlite
    .prepare(
      `SELECT ps.published_at AS publishedAt, u.name AS publishedBy
       FROM publish_snapshots ps
       LEFT JOIN users u ON u.id = ps.published_by
       ORDER BY ps.version_number DESC
       LIMIT 1`,
    )
    .get() as { publishedAt: number; publishedBy: string | null } | undefined;

  const funnelRow = sqlite
    .prepare(
      `SELECT name, steps_json AS stepsJson, window_hours AS windowHours
       FROM funnels ORDER BY is_primary DESC, created_at DESC LIMIT 1`,
    )
    .get() as { name: string; stepsJson: string; windowHours: number } | undefined;

  let primaryFunnel: ShellCounts["primaryFunnel"] = null;
  if (funnelRow) {
    try {
      const steps = JSON.parse(funnelRow.stepsJson) as FunnelStep[];
      const ev = evaluateFunnel(
        steps,
        { fromMs: thirtyDaysAgo, toMs: now, windowHours: funnelRow.windowHours },
        sqlite,
      );
      primaryFunnel = {
        name: funnelRow.name,
        conversionPct: ev.overallConversionPct,
        entered: ev.totalEntered,
        completed: ev.totalCompleted,
      };
    } catch {
      primaryFunnel = null;
    }
  }

  const rawLeads = sqlite
    .prepare(
      `SELECT id, form_slug AS formSlug, status, data_json AS dataJson, created_at AS createdAt
       FROM leads ORDER BY created_at DESC LIMIT 4`,
    )
    .all() as Array<{
    id: string;
    formSlug: string;
    status: string;
    dataJson: string;
    createdAt: number;
  }>;

  const recentLeads: RecentLeadPreview[] = rawLeads.map((r) => {
    let data: Record<string, string> = {};
    try {
      data = JSON.parse(r.dataJson) as Record<string, string>;
    } catch {
      data = {};
    }
    return {
      id: r.id,
      name: data.name || data.email || "Visitor",
      subtitle: data.company || data.email || data.phone || "Website form",
      formSlug: r.formSlug,
      status: r.status,
      createdAt: r.createdAt,
    };
  });

  const fourteenDaysAgo = now - 13 * 24 * 60 * 60 * 1000;
  const rawDaily = sqlite
    .prepare(
      `SELECT
         strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
         COUNT(DISTINCT session_id) AS visitors,
         SUM(CASE WHEN event_type IN ('click', 'form_submit', 'custom') THEN 1 ELSE 0 END) AS interactions
       FROM analytics_events
       WHERE created_at >= ?
       GROUP BY day`,
    )
    .all(fourteenDaysAgo) as Array<{
    day: string;
    visitors: number;
    interactions: number;
  }>;

  const byDay = new Map(rawDaily.map((r) => [r.day, r]));
  const dailySeries: DailyPoint[] = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date(now - i * 24 * 60 * 60 * 1000);
    const iso = d.toISOString().slice(0, 10);
    const row = byDay.get(iso);
    dailySeries.push({
      date: iso,
      label: formatDayShort(iso),
      visitors: row?.visitors ?? 0,
      interactions: row?.interactions ?? 0,
    });
  }

  return {
    counts: {
      pendingDrafts: nav.pendingDrafts,
      newLeads: nav.newLeads,
      publishedVersion: nav.publishedVersion,
      ga4Enabled: Boolean(extra?.ga4Enabled),
      uniqueVisitors30d: extra?.uniqueVisitors30d ?? 0,
      totalLeads: extra?.totalLeads ?? 0,
      lastPublishedAt: snapRow?.publishedAt ?? null,
      lastPublishedBy: snapRow?.publishedBy ?? null,
      primaryFunnel,
    },
    dailySeries,
    recentLeads,
  };
}

export interface InitialFunnelsPayload {
  funnels: Array<{
    id: string;
    name: string;
    description: string;
    steps: FunnelStep[];
    windowHours: number;
    isPrimary: boolean;
  }>;
  activeId: string;
  evaluation: FunnelEvaluation | null;
}

export function getInitialFunnelsData(days = 30): InitialFunnelsPayload {
  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, name, description, steps_json AS stepsJson, window_hours AS windowHours,
              is_primary AS isPrimary
       FROM funnels ORDER BY is_primary DESC, created_at DESC`,
    )
    .all() as Array<{
    id: string;
    name: string;
    description: string;
    stepsJson: string;
    windowHours: number;
    isPrimary: number;
  }>;

  const funnels = rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    steps: JSON.parse(r.stepsJson) as FunnelStep[],
    windowHours: r.windowHours,
    isPrimary: Boolean(r.isPrimary),
  }));

  const active = funnels[0] ?? null;
  const toMs = Date.now();
  const fromMs = toMs - days * 24 * 60 * 60 * 1000;
  const evaluation = active
    ? evaluateFunnel(active.steps, { fromMs, toMs, windowHours: active.windowHours }, sqlite)
    : null;

  return { funnels, activeId: active?.id ?? "", evaluation };
}

export interface InitialLeadRow {
  id: string;
  formSlug: string;
  status: string;
  data: Record<string, string>;
  sourcePath: string;
  utmSource: string;
  utmCampaign: string;
  notes: string;
  createdAt: number;
}

export interface InitialJourneyEvent {
  id: number;
  eventType: string;
  path: string;
  target: string;
  createdAt: number;
}

export function getInitialLeadsData(): {
  leads: InitialLeadRow[];
  initialJourney: InitialJourneyEvent[];
} {
  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, form_slug AS formSlug, status, data_json AS dataJson,
              session_id AS sessionId, source_path AS sourcePath,
              utm_source AS utmSource, utm_campaign AS utmCampaign,
              notes, created_at AS createdAt
       FROM leads ORDER BY created_at DESC LIMIT 200`,
    )
    .all() as Array<{
    id: string;
    formSlug: string;
    status: string;
    dataJson: string;
    sessionId: string | null;
    sourcePath: string;
    utmSource: string;
    utmCampaign: string;
    notes: string;
    createdAt: number;
  }>;

  const leads: InitialLeadRow[] = rows.map((r) => {
    let data: Record<string, string> = {};
    try {
      data = JSON.parse(r.dataJson) as Record<string, string>;
    } catch {
      data = {};
    }
    return {
      id: r.id,
      formSlug: r.formSlug,
      status: r.status,
      data,
      sourcePath: r.sourcePath,
      utmSource: r.utmSource,
      utmCampaign: r.utmCampaign,
      notes: r.notes,
      createdAt: r.createdAt,
    };
  });

  const firstSession = rows[0]?.sessionId;
  const initialJourney = firstSession
    ? (sqlite
        .prepare(
          `SELECT id, event_type AS eventType, path, target, created_at AS createdAt
           FROM analytics_events
           WHERE session_id = ?
           ORDER BY created_at ASC
           LIMIT 100`,
        )
        .all(firstSession) as InitialJourneyEvent[])
    : [];

  return { leads, initialJourney };
}

export function getInitialAnalyticsData(days = 30) {
  const { sqlite } = getDb();
  const firstParty = getFirstPartyAnalytics(days, sqlite);
  const ga4Row = sqlite.prepare(`SELECT enabled FROM ga4_config WHERE id = 1`).get() as
    { enabled: number } | undefined;
  return { firstParty, ga4Configured: Boolean(ga4Row?.enabled) };
}

export interface InitialPageGroup {
  slug: string;
  label: string;
  path: string;
  description: string;
  fields: Array<{
    key: string;
    fieldKey: string;
    def: BaseFieldDef;
    draftValue: string;
    publishedValue: string;
    isDirty: boolean;
  }>;
}

export function getInitialPagesData(): InitialPageGroup[] {
  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(`SELECT key, draft_value, published_value FROM content_fields`)
    .all() as Array<{ key: string; draft_value: string; published_value: string }>;

  const byKey = new Map(rows.map((r) => [r.key, r]));
  return Object.entries(cmsConfig.pages).map(([pageSlug, page]) => ({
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
      };
    }),
  }));
}

export interface InitialSnapshotRow {
  id: string;
  versionNumber: number;
  publishedAt: number;
  publishedByEmail: string | null;
  revalidateStatus: string;
  diffSummary: { count?: number; rollbackFrom?: number };
}

export function getInitialPublishData(): {
  pending: PendingChange[];
  snapshots: InitialSnapshotRow[];
} {
  const { sqlite } = getDb();
  const pending = getPendingChanges(sqlite);
  const rows = sqlite
    .prepare(
      `SELECT ps.id, ps.version_number AS versionNumber, ps.diff_summary_json AS diffSummaryJson,
              ps.published_at AS publishedAt, ps.revalidate_status AS revalidateStatus,
              u.email AS publishedByEmail
       FROM publish_snapshots ps
       LEFT JOIN users u ON u.id = ps.published_by
       ORDER BY ps.version_number DESC
       LIMIT 25`,
    )
    .all() as Array<{
    id: string;
    versionNumber: number;
    diffSummaryJson: string;
    publishedAt: number;
    revalidateStatus: string;
    publishedByEmail: string | null;
  }>;

  return {
    pending,
    snapshots: rows.map((s) => ({
      id: s.id,
      versionNumber: s.versionNumber,
      publishedAt: s.publishedAt,
      publishedByEmail: s.publishedByEmail,
      revalidateStatus: s.revalidateStatus,
      diffSummary: JSON.parse(s.diffSummaryJson) as { count?: number; rollbackFrom?: number },
    })),
  };
}
