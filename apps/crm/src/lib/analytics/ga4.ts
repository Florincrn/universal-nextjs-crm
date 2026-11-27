import { BetaAnalyticsDataClient } from "@google-analytics/data";
import { getDb } from "@/db";
import { decryptSecret } from "@/lib/security/crypto";

export interface Ga4InsightsReport {
  connected: boolean;
  cached?: boolean;
  updatedAt?: number;
  error?: string;
  measurementId?: string;
  overview?: {
    activeUsers: number;
    sessions: number;
    screenPageViews: number;
    engagementRatePct: number;
    avgSessionDurationSec: number;
    realtimeUsers: number;
  };
  channels?: Array<{ channel: string; sessions: number; users: number }>;
  countries?: Array<{ country: string; users: number }>;
}

export async function getGa4Insights(days = 30): Promise<Ga4InsightsReport> {
  const { sqlite } = getDb();
  const cfg = sqlite
    .prepare(
      `SELECT property_id, measurement_id, service_account_enc, enabled, cache_ttl_minutes
       FROM ga4_config WHERE id = 1 LIMIT 1`,
    )
    .get() as
    | {
        property_id: string;
        measurement_id: string;
        service_account_enc: string | null;
        enabled: number;
        cache_ttl_minutes: number;
      }
    | undefined;

  if (!cfg || !cfg.enabled || !cfg.property_id || !cfg.service_account_enc) {
    return {
      connected: false,
      measurementId: cfg?.measurement_id || undefined,
    };
  }

  const cacheKey = `ga4:overview:${days}d`;
  const now = Date.now();
  const cached = sqlite
    .prepare(`SELECT payload_json, expires_at, updated_at FROM ga4_cache WHERE cache_key = ?`)
    .get(cacheKey) as { payload_json: string; expires_at: number; updated_at: number } | undefined;

  if (cached && cached.expires_at > now) {
    return {
      ...(JSON.parse(cached.payload_json) as Ga4InsightsReport),
      cached: true,
      updatedAt: cached.updated_at,
    };
  }

  let client: BetaAnalyticsDataClient | null = null;
  try {
    const creds = JSON.parse(decryptSecret(cfg.service_account_enc)) as {
      client_email: string;
      private_key: string;
    };

    client = new BetaAnalyticsDataClient({
      credentials: {
        client_email: creds.client_email,
        private_key: creds.private_key,
      },
    });

    const property = `properties/${cfg.property_id.replace(/^properties\//, "")}`;
    const startDate = `${Math.min(365, Math.max(1, days))}daysAgo`;
    const callOpts = { timeout: 8000 };

    const [[overviewRes], [channelsRes], [countriesRes], [realtimeRes]] = await Promise.all([
      client.runReport(
        {
          property,
          dateRanges: [{ startDate, endDate: "today" }],
          metrics: [
            { name: "activeUsers" },
            { name: "sessions" },
            { name: "screenPageViews" },
            { name: "engagementRate" },
            { name: "averageSessionDuration" },
          ],
        },
        callOpts,
      ),
      client.runReport(
        {
          property,
          dateRanges: [{ startDate, endDate: "today" }],
          dimensions: [{ name: "sessionDefaultChannelGroup" }],
          metrics: [{ name: "sessions" }, { name: "activeUsers" }],
          limit: 8,
        },
        callOpts,
      ),
      client.runReport(
        {
          property,
          dateRanges: [{ startDate, endDate: "today" }],
          dimensions: [{ name: "country" }],
          metrics: [{ name: "activeUsers" }],
          limit: 8,
        },
        callOpts,
      ),
      client
        .runRealtimeReport(
          {
            property,
            metrics: [{ name: "activeUsers" }],
          },
          callOpts,
        )
        .catch(() => [{ rows: [] }]),
    ]);

    const vals = overviewRes.rows?.[0]?.metricValues ?? [];
    const realtimeUsers = Number(realtimeRes.rows?.[0]?.metricValues?.[0]?.value ?? 0);

    const report: Ga4InsightsReport = {
      connected: true,
      cached: false,
      updatedAt: now,
      measurementId: cfg.measurement_id || undefined,
      overview: {
        activeUsers: Number(vals[0]?.value ?? 0),
        sessions: Number(vals[1]?.value ?? 0),
        screenPageViews: Number(vals[2]?.value ?? 0),
        engagementRatePct: Number((Number(vals[3]?.value ?? 0) * 100).toFixed(1)),
        avgSessionDurationSec: Math.round(Number(vals[4]?.value ?? 0)),
        realtimeUsers,
      },
      channels: (channelsRes.rows ?? []).map((r) => ({
        channel: r.dimensionValues?.[0]?.value ?? "Other",
        sessions: Number(r.metricValues?.[0]?.value ?? 0),
        users: Number(r.metricValues?.[1]?.value ?? 0),
      })),
      countries: (countriesRes.rows ?? []).map((r) => ({
        country: r.dimensionValues?.[0]?.value ?? "Unknown",
        users: Number(r.metricValues?.[0]?.value ?? 0),
      })),
    };

    const ttlMs = Math.max(5, Math.min(240, cfg.cache_ttl_minutes || 30)) * 60 * 1000;
    sqlite.prepare(`DELETE FROM ga4_cache WHERE expires_at <= ?`).run(now);
    sqlite
      .prepare(
        `INSERT INTO ga4_cache (cache_key, payload_json, expires_at, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           expires_at = excluded.expires_at,
           updated_at = excluded.updated_at`,
      )
      .run(cacheKey, JSON.stringify(report), now + ttlMs, now);

    return report;
  } catch (err) {
    return {
      connected: true,
      measurementId: cfg.measurement_id || undefined,
      error:
        err instanceof Error
          ? `GA4 Data API error: ${err.message.slice(0, 180)}`
          : "Could not load GA4 report.",
    };
  } finally {
    if (client) {
      await client.close().catch(() => {});
    }
  }
}
