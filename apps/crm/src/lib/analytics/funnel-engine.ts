import type Database from "better-sqlite3";
import { getDb } from "@/db";

export type AnalyticsEventType = "pageview" | "click" | "form_start" | "form_submit" | "custom";

export interface FunnelStep {
  id: string;
  label: string;
  eventType: AnalyticsEventType;
  path?: string;
  target?: string;
}

export interface FunnelStepResult {
  stepId: string;
  label: string;
  eventType: AnalyticsEventType;
  sessions: number;
  conversionFromStartPct: number;
  conversionFromPrevPct: number;
  dropOffCount: number;
  dropOffPct: number;
  medianSecondsFromPrev: number | null;
}

export interface FunnelEvaluation {
  totalEntered: number;
  totalCompleted: number;
  overallConversionPct: number;
  steps: FunnelStepResult[];
  byDevice: Array<{ device: string; entered: number; completed: number; ratePct: number }>;
  byUtmSource: Array<{ source: string; entered: number; completed: number; ratePct: number }>;
}

function matchesStep(
  ev: { event_type: string; path: string; target: string },
  step: FunnelStep,
): boolean {
  if (ev.event_type !== step.eventType) return false;
  if (step.path && step.path.trim() !== "") {
    const p = step.path.trim();
    if (p.endsWith("*")) {
      if (!ev.path.startsWith(p.slice(0, -1))) return false;
    } else if (ev.path !== p) {
      return false;
    }
  }
  if (step.target && step.target.trim() !== "") {
    if (ev.target !== step.target.trim()) return false;
  }
  return true;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : Math.round(sorted[mid]);
}

/**
 * Evaluates a strict chronological multi-step funnel per session within `windowHours`.
 */
export function evaluateFunnel(
  steps: FunnelStep[],
  opts: {
    fromMs: number;
    toMs: number;
    windowHours?: number;
    utmSource?: string;
    deviceType?: string;
  },
  sqliteOverride?: Database.Database,
): FunnelEvaluation {
  if (steps.length === 0) {
    return {
      totalEntered: 0,
      totalCompleted: 0,
      overallConversionPct: 0,
      steps: [],
      byDevice: [],
      byUtmSource: [],
    };
  }

  const sqlite = sqliteOverride ?? getDb().sqlite;
  const windowMs = (opts.windowHours ?? 24) * 60 * 60 * 1000;

  const uniqueEventTypes = Array.from(new Set(steps.map((s) => s.eventType)));
  const where = [
    "created_at >= ?",
    "created_at <= ?",
    `event_type IN (${uniqueEventTypes.map(() => "?").join(", ")})`,
  ];
  const params: unknown[] = [opts.fromMs, opts.toMs, ...uniqueEventTypes];
  if (opts.utmSource) {
    where.push("utm_source = ?");
    params.push(opts.utmSource);
  }
  if (opts.deviceType) {
    where.push("device_type = ?");
    params.push(opts.deviceType);
  }

  const rows = sqlite
    .prepare(
      `SELECT session_id, event_type, path, target, device_type, utm_source, created_at
       FROM analytics_events
       WHERE ${where.join(" AND ")}
       ORDER BY session_id ASC, created_at ASC, id ASC`,
    )
    .all(...params) as Array<{
    session_id: string;
    event_type: string;
    path: string;
    target: string;
    device_type: string;
    utm_source: string;
    created_at: number;
  }>;

  // Group events by session_id
  const bySession = new Map<string, typeof rows>();
  for (const r of rows) {
    let list = bySession.get(r.session_id);
    if (!list) {
      list = [];
      bySession.set(r.session_id, list);
    }
    list.push(r);
  }

  const stepCounts = new Array<number>(steps.length).fill(0);
  const stepDeltasSec: number[][] = Array.from({ length: steps.length }, () => []);
  const deviceStats = new Map<string, { entered: number; completed: number }>();
  const utmStats = new Map<string, { entered: number; completed: number }>();

  for (const events of bySession.values()) {
    let stepIndex = 0;
    let firstTs = 0;
    let prevTs = 0;
    let device = "desktop";
    let utm = "(direct)";

    for (const ev of events) {
      if (stepIndex >= steps.length) break;
      const targetStep = steps[stepIndex];
      if (!matchesStep(ev, targetStep)) continue;

      if (stepIndex === 0) {
        firstTs = ev.created_at;
        prevTs = ev.created_at;
        device = ev.device_type || "desktop";
        utm = ev.utm_source || "(direct)";
        stepCounts[0]++;
        stepIndex = 1;
      } else {
        if (ev.created_at - firstTs <= windowMs && ev.created_at >= prevTs) {
          stepCounts[stepIndex]++;
          stepDeltasSec[stepIndex].push(Math.max(0, (ev.created_at - prevTs) / 1000));
          prevTs = ev.created_at;
          stepIndex++;
        }
      }
    }

    if (stepIndex >= 1) {
      const completed = stepIndex === steps.length;
      const d = deviceStats.get(device) ?? { entered: 0, completed: 0 };
      d.entered++;
      if (completed) d.completed++;
      deviceStats.set(device, d);

      const u = utmStats.get(utm) ?? { entered: 0, completed: 0 };
      u.entered++;
      if (completed) u.completed++;
      utmStats.set(utm, u);
    }
  }

  const totalEntered = stepCounts[0] ?? 0;
  const totalCompleted = stepCounts[steps.length - 1] ?? 0;

  const stepResults: FunnelStepResult[] = steps.map((step, i) => {
    const count = stepCounts[i] ?? 0;
    const prevCount = i === 0 ? count : (stepCounts[i - 1] ?? 0);
    const dropOffCount = i === 0 ? 0 : Math.max(0, prevCount - count);
    const conversionFromStartPct =
      totalEntered > 0 ? Number(((count / totalEntered) * 100).toFixed(1)) : 0;
    const conversionFromPrevPct =
      i === 0
        ? count > 0
          ? 100
          : 0
        : prevCount > 0
          ? Number(((count / prevCount) * 100).toFixed(1))
          : 0;
    const dropOffPct =
      i === 0 ? 0 : prevCount > 0 ? Number(((dropOffCount / prevCount) * 100).toFixed(1)) : 0;

    return {
      stepId: step.id,
      label: step.label,
      eventType: step.eventType,
      sessions: count,
      conversionFromStartPct,
      conversionFromPrevPct,
      dropOffCount,
      dropOffPct,
      medianSecondsFromPrev: i === 0 ? null : median(stepDeltasSec[i]),
    };
  });

  return {
    totalEntered,
    totalCompleted,
    overallConversionPct:
      totalEntered > 0 ? Number(((totalCompleted / totalEntered) * 100).toFixed(1)) : 0,
    steps: stepResults,
    byDevice: Array.from(deviceStats.entries())
      .map(([device, s]) => ({
        device,
        entered: s.entered,
        completed: s.completed,
        ratePct: s.entered > 0 ? Number(((s.completed / s.entered) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.entered - a.entered),
    byUtmSource: Array.from(utmStats.entries())
      .map(([source, s]) => ({
        source,
        entered: s.entered,
        completed: s.completed,
        ratePct: s.entered > 0 ? Number(((s.completed / s.entered) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.entered - a.entered)
      .slice(0, 10),
  };
}

export function getFirstPartyAnalytics(days = 30, sqliteOverride?: Database.Database) {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const clampedDays = Math.min(365, Math.max(1, days));
  const fromMs = Date.now() - clampedDays * 24 * 60 * 60 * 1000;

  const summary = sqlite
    .prepare(
      `SELECT
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS pageviews,
        COUNT(DISTINCT session_id) AS uniqueSessions,
        SUM(CASE WHEN event_type = 'click' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN event_type = 'form_start' THEN 1 ELSE 0 END) AS formStarts,
        SUM(CASE WHEN event_type = 'form_submit' THEN 1 ELSE 0 END) AS formSubmits
       FROM analytics_events
       WHERE created_at >= ?`,
    )
    .get(fromMs) as {
    pageviews: number | null;
    uniqueSessions: number;
    clicks: number | null;
    formStarts: number | null;
    formSubmits: number | null;
  };

  const rawDaily = sqlite
    .prepare(
      `SELECT
        strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day,
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) AS pageviews,
        COUNT(DISTINCT session_id) AS sessions,
        SUM(CASE WHEN event_type IN ('click', 'form_submit', 'custom') THEN 1 ELSE 0 END) AS interactions
       FROM analytics_events
       WHERE created_at >= ?
       GROUP BY day
       ORDER BY day ASC`,
    )
    .all(fromMs) as Array<{
    day: string;
    pageviews: number;
    sessions: number;
    interactions: number;
  }>;

  const topPages = sqlite
    .prepare(
      `SELECT path, COUNT(*) AS views, COUNT(DISTINCT session_id) AS sessions
       FROM analytics_events
       WHERE created_at >= ? AND event_type = 'pageview'
       GROUP BY path
       ORDER BY views DESC
       LIMIT 12`,
    )
    .all(fromMs) as Array<{ path: string; views: number; sessions: number }>;

  const topButtons = sqlite
    .prepare(
      `SELECT target, COUNT(*) AS clicks, COUNT(DISTINCT session_id) AS sessions
       FROM analytics_events
       WHERE created_at >= ? AND event_type = 'click' AND target != ''
       GROUP BY target
       ORDER BY clicks DESC
       LIMIT 12`,
    )
    .all(fromMs) as Array<{ target: string; clicks: number; sessions: number }>;

  const topForms = sqlite
    .prepare(
      `SELECT
        target,
        SUM(CASE WHEN event_type = 'form_start' THEN 1 ELSE 0 END) AS starts,
        SUM(CASE WHEN event_type = 'form_submit' THEN 1 ELSE 0 END) AS submits
       FROM analytics_events
       WHERE created_at >= ? AND event_type IN ('form_start', 'form_submit') AND target != ''
       GROUP BY target
       ORDER BY submits DESC, starts DESC
       LIMIT 12`,
    )
    .all(fromMs) as Array<{ target: string; starts: number; submits: number }>;

  const topUtm = sqlite
    .prepare(
      `SELECT
        COALESCE(NULLIF(utm_source, ''), '(direct)') AS source,
        COALESCE(NULLIF(utm_campaign, ''), '-') AS campaign,
        COUNT(DISTINCT session_id) AS sessions
       FROM analytics_events
       WHERE created_at >= ?
       GROUP BY source, campaign
       ORDER BY sessions DESC
       LIMIT 10`,
    )
    .all(fromMs) as Array<{ source: string; campaign: string; sessions: number }>;

  const devices = sqlite
    .prepare(
      `SELECT device_type AS device, COUNT(DISTINCT session_id) AS sessions
       FROM analytics_events
       WHERE created_at >= ?
       GROUP BY device_type
       ORDER BY sessions DESC`,
    )
    .all(fromMs) as Array<{ device: string; sessions: number }>;

  const detectedTargets = sqlite
    .prepare(
      `SELECT DISTINCT event_type AS eventType, target, path
       FROM analytics_events
       WHERE created_at >= ?
       ORDER BY event_type ASC, target ASC
       LIMIT 100`,
    )
    .all(fromMs) as Array<{ eventType: string; target: string; path: string }>;

  const starts = summary.formStarts ?? 0;
  const submits = summary.formSubmits ?? 0;
  const formCompletionRatePct =
    starts > 0 ? Number(((submits / starts) * 100).toFixed(1)) : submits > 0 ? 100 : 0;

  return {
    days: clampedDays,
    summary: {
      pageviews: summary.pageviews ?? 0,
      uniqueSessions: summary.uniqueSessions ?? 0,
      clicks: summary.clicks ?? 0,
      formStarts: starts,
      formSubmits: submits,
      formCompletionRatePct,
    },
    daily: rawDaily,
    topPages,
    topButtons,
    topForms,
    topUtm,
    devices,
    detectedTargets,
  };
}
