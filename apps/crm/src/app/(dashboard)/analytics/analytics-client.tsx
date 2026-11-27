"use client";

import * as React from "react";
import Link from "next/link";
import { CaretRight, Desktop, DeviceMobile, DeviceTablet, GoogleLogo } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/input";
import { TrafficTrendChart } from "@/components/dashboard/traffic-trend-chart";
import { DEVICE_NAMES, humanizeTarget, PAGE_LABELS, SOURCE_LABELS } from "@/lib/labels";
import { formatDayShort, formatNumber, formatPercent } from "@/lib/utils";
import type { Ga4InsightsReport } from "@/lib/analytics/ga4";

interface FirstPartyData {
  days: number;
  summary: {
    pageviews: number;
    uniqueSessions: number;
    clicks: number;
    formStarts: number;
    formSubmits: number;
    formCompletionRatePct: number;
  };
  daily: Array<{ day: string; pageviews: number; sessions: number; interactions: number }>;
  topPages: Array<{ path: string; views: number; sessions: number }>;
  topButtons: Array<{ target: string; clicks: number; sessions: number }>;
  topForms: Array<{ target: string; starts: number; submits: number }>;
  topUtm: Array<{ source: string; campaign: string; sessions: number }>;
  devices: Array<{ device: string; sessions: number }>;
}

const DEVICE_ICONS: Record<string, React.ReactNode> = {
  desktop: <Desktop size={16} />,
  mobile: <DeviceMobile size={16} />,
  tablet: <DeviceTablet size={16} />,
};

export function AnalyticsClient({
  initialFirstParty,
  initialGa4Configured,
}: {
  initialFirstParty: FirstPartyData;
  initialGa4Configured: boolean;
}) {
  const [days, setDays] = React.useState(initialFirstParty.days || 30);
  const [tab, setTab] = React.useState<"site" | "ga4">("site");
  const [firstParty, setFirstParty] = React.useState<FirstPartyData>(initialFirstParty);
  const [ga4, setGa4] = React.useState<Ga4InsightsReport | null>(
    initialGa4Configured ? null : { connected: false },
  );
  const [loading, setLoading] = React.useState(false);
  const [ga4Loading, setGa4Loading] = React.useState(false);
  const isFirstMount = React.useRef(true);

  React.useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    fetch(`/api/admin/analytics?days=${days}&includeGa4=0`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.firstParty) setFirstParty(data.firstParty);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [days]);

  React.useEffect(() => {
    if (tab !== "ga4" || !initialGa4Configured) return;
    const ctrl = new AbortController();
    setGa4Loading(true);
    fetch(`/api/admin/analytics?days=${days}&includeGa4=1`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.ga4) setGa4(data.ga4);
      })
      .catch(() => {})
      .finally(() => {
        if (!ctrl.signal.aborted) setGa4Loading(false);
      });
    return () => ctrl.abort();
  }, [tab, days, initialGa4Configured]);

  const chartData = React.useMemo(
    () =>
      (firstParty?.daily ?? []).map((d) => ({
        label: formatDayShort(d.day),
        primary: d.pageviews,
        secondary: d.interactions,
      })),
    [firstParty],
  );

  const headline =
    tab === "ga4"
      ? ga4?.connected && ga4.overview
        ? `${formatNumber(ga4.overview.activeUsers)} active users in Google Analytics`
        : "Google Analytics 4"
      : firstParty && firstParty.summary.uniqueSessions > 0
        ? `${formatNumber(firstParty.summary.uniqueSessions)} people visited your site in the last ${days} days`
        : "Traffic & interaction analytics";

  const maxPageViews = firstParty?.topPages[0]?.views || 1;
  const maxButtonClicks = firstParty?.topButtons[0]?.clicks || 1;
  const totalDeviceSessions = firstParty?.devices.reduce((acc, d) => acc + d.sessions, 0) || 1;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-5 border-b border-border pb-7 lg:flex-row lg:items-end lg:justify-between">
        <h1 className="max-w-2xl font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
          {headline}
        </h1>

        <div
          role="group"
          aria-label="Date range"
          className="inline-flex border border-border bg-surface self-start lg:self-auto"
        >
          {[
            { d: 7, label: "7 days" },
            { d: 30, label: "30 days" },
            { d: 90, label: "90 days" },
          ].map((item) => (
            <button
              key={item.d}
              type="button"
              onClick={() => setDays(item.d)}
              className={`h-10 px-4 text-[13.5px] font-medium transition-colors cursor-pointer ${
                days === item.d
                  ? "bg-[var(--brand-accent)] text-[#F4F5F6]"
                  : "text-secondary hover:bg-subtle hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-nowrap items-center gap-7 overflow-x-auto border-b border-border">
        <button
          type="button"
          onClick={() => setTab("site")}
          className={`relative shrink-0 whitespace-nowrap pb-3.5 text-[14.5px] sm:text-[15px] transition-colors cursor-pointer ${
            tab === "site" ? "font-semibold text-ink" : "font-normal text-secondary hover:text-ink"
          }`}
        >
          Website Activity
          {tab === "site" ? (
            <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#1350C6]" />
          ) : null}
        </button>

        <button
          type="button"
          onClick={() => setTab("ga4")}
          className={`relative inline-flex shrink-0 whitespace-nowrap items-center gap-2 pb-3.5 text-[14.5px] sm:text-[15px] transition-colors cursor-pointer ${
            tab === "ga4" ? "font-semibold text-ink" : "font-normal text-secondary hover:text-ink"
          }`}
        >
          <span>Google Analytics 4</span>
          <span
            className={`h-2 w-2 ${initialGa4Configured ? "bg-emerald-400" : "bg-muted"}`}
            aria-hidden="true"
          />
          {tab === "ga4" ? (
            <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#1350C6]" />
          ) : null}
        </button>
      </div>

      {loading && !firstParty ? (
        <div className="crm-card p-6 space-y-5">
          <div className="grid grid-cols-4 gap-4">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
          <Skeleton className="h-[260px] w-full" />
        </div>
      ) : tab === "site" && firstParty ? (
        <div className="space-y-8">
          <div className="crm-card overflow-hidden">
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Unique visitors</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(firstParty.summary.uniqueSessions)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Cookieless daily sessions
                </div>
              </div>

              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Page views</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(firstParty.summary.pageviews)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Total views in {days} days
                </div>
              </div>

              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Button clicks</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(firstParty.summary.clicks)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Clicks on tracked CTAs
                </div>
              </div>

              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Form submissions</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(firstParty.summary.formSubmits)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  {formatPercent(firstParty.summary.formCompletionRatePct)} completion rate
                </div>
              </div>
            </div>

            <div className="border-t border-border px-6 pt-5 pb-6">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="text-[15px] font-medium text-ink">
                  Daily traffic over the last {days} days
                </div>
                <div className="flex items-center gap-5 text-[13px] font-light text-secondary">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 bg-[#1350C6]" />
                    Page views
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 bg-emerald-400" />
                    Clicks & forms
                  </span>
                </div>
              </div>

              <TrafficTrendChart
                data={chartData}
                primaryLabel="Page views"
                secondaryLabel="Clicks & forms"
                height={270}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-3">
              <h2 className="font-heading text-[18px] font-semibold text-ink">
                Most clicked buttons
              </h2>
              <div className="crm-card overflow-hidden">
                {firstParty.topButtons.length === 0 ? (
                  <p className="p-6 text-[14px] font-light text-secondary">
                    No button clicks recorded in this period yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {firstParty.topButtons.map((b) => (
                      <li key={b.target} className="px-6 py-4 space-y-2">
                        <div className="flex items-baseline justify-between gap-4">
                          <span className="text-[15px] font-medium text-ink">
                            {humanizeTarget(b.target)}
                          </span>
                          <span className="tabular-nums text-[14px]">
                            <strong className="font-semibold text-ink">
                              {formatNumber(b.clicks)}
                            </strong>
                            <span className="ml-2 text-[13px] font-light text-muted">
                              ({formatNumber(b.sessions)} visitors)
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-canvas">
                          <div
                            className="h-full bg-[#1350C6]"
                            style={{ width: `${Math.max(4, (b.clicks / maxButtonClicks) * 100)}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-heading text-[18px] font-semibold text-ink">Form completion</h2>
              <div className="crm-card overflow-hidden">
                {firstParty.topForms.length === 0 ? (
                  <p className="p-6 text-[14px] font-light text-secondary">
                    No form submissions in this period.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {firstParty.topForms.map((f) => {
                      const rate = f.starts > 0 ? Math.min(100, (f.submits / f.starts) * 100) : 100;
                      return (
                        <li key={f.target} className="px-6 py-4 space-y-2">
                          <div className="flex items-baseline justify-between gap-4">
                            <span className="text-[15px] font-medium text-ink">
                              {f.target === "quote"
                                ? "Quote Request"
                                : f.target === "contact"
                                  ? "Contact Form"
                                  : humanizeTarget(f.target)}
                            </span>
                            <span className="tabular-nums text-[14px]">
                              <strong className="font-semibold text-ink">
                                {formatNumber(f.submits)} submitted
                              </strong>
                              <span className="ml-2 text-[13px] font-light text-muted">
                                of {formatNumber(f.starts)} started ({rate.toFixed(0)}%)
                              </span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-canvas">
                            <div
                              className="h-full bg-emerald-400"
                              style={{ width: `${Math.max(4, rate)}%` }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-heading text-[18px] font-semibold text-ink">Most viewed pages</h2>
              <div className="crm-card overflow-hidden">
                {firstParty.topPages.length === 0 ? (
                  <p className="p-6 text-[14px] font-light text-secondary">
                    No pages recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {firstParty.topPages.map((p) => (
                      <li key={p.path} className="px-6 py-4 space-y-2">
                        <div className="flex items-baseline justify-between gap-4">
                          <div className="min-w-0">
                            <span className="text-[15px] font-medium text-ink">
                              {PAGE_LABELS[p.path] ?? p.path}
                            </span>
                            {PAGE_LABELS[p.path] ? (
                              <span className="ml-2 text-[13px] font-light text-muted">
                                {p.path}
                              </span>
                            ) : null}
                          </div>
                          <span className="shrink-0 tabular-nums text-[14px]">
                            <strong className="font-semibold text-ink">
                              {formatNumber(p.views)}
                            </strong>
                            <span className="ml-1.5 text-[13px] font-light text-muted">views</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-canvas">
                          <div
                            className="h-full bg-[#1350C6]"
                            style={{ width: `${Math.max(4, (p.views / maxPageViews) * 100)}%` }}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <section className="space-y-3">
              <h2 className="font-heading text-[18px] font-semibold text-ink">
                Where visitors come from
              </h2>
              <div className="crm-card overflow-hidden">
                {firstParty.devices.length > 0 ? (
                  <div className="grid grid-cols-3 divide-x divide-border border-b border-border bg-subtle/35">
                    {firstParty.devices.slice(0, 3).map((d) => {
                      const label = DEVICE_NAMES[d.device] ?? d.device;
                      const icon = DEVICE_ICONS[d.device] ?? <Desktop size={16} />;
                      const pct = ((d.sessions / totalDeviceSessions) * 100).toFixed(0);
                      return (
                        <div key={d.device} className="px-4 py-3.5">
                          <div className="flex items-center gap-2 text-[13px] font-light text-muted">
                            {icon}
                            <span>{label}</span>
                          </div>
                          <div className="mt-1 font-heading text-[20px] font-bold text-ink tabular-nums">
                            {pct}%
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : null}

                <ul className="divide-y divide-border">
                  {firstParty.topUtm.map((u, idx) => (
                    <li
                      key={`${u.source}-${u.campaign}-${idx}`}
                      className="flex items-center justify-between gap-4 px-6 py-3.5 text-[14.5px]"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-ink">
                          {SOURCE_LABELS[u.source] ?? u.source}
                        </span>
                        {u.campaign && u.campaign !== "-" ? (
                          <span className="ml-2 text-[13px] font-light text-muted">
                            {u.campaign}
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 tabular-nums text-[14px] text-secondary">
                        <strong className="font-semibold text-ink">
                          {formatNumber(u.sessions)}
                        </strong>{" "}
                        visitors
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {ga4Loading ? (
            <div className="crm-card p-6 space-y-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
                <Skeleton className="h-20" />
              </div>
            </div>
          ) : !ga4?.connected ? (
            <div className="crm-card p-10 flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
              <div className="max-w-xl space-y-2">
                <div className="flex items-center gap-2.5 text-ink">
                  <GoogleLogo size={22} weight="bold" />
                  <h2 className="font-heading text-[20px] font-semibold">
                    Connect Google Analytics 4
                  </h2>
                </div>
                <p className="text-[14.5px] font-light text-secondary leading-relaxed">
                  View Google Ads attribution, organic search channels, visitor countries, and
                  real-time active users directly inside your dashboard.
                </p>
              </div>
              <Link href="/settings" className="shrink-0">
                <Button variant="primary" size="md">
                  <span>Configure GA4</span>
                  <CaretRight size={16} />
                </Button>
              </Link>
            </div>
          ) : ga4.error ? (
            <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-4 text-[14px] text-rose-300">
              {ga4.error}
            </div>
          ) : ga4.overview ? (
            <>
              <div className="crm-card grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
                <div className="p-6">
                  <div className="text-[13px] font-light text-muted">Active users</div>
                  <div className="mt-2 font-heading text-[34px] font-bold text-ink tabular-nums">
                    {formatNumber(ga4.overview.activeUsers)}
                  </div>
                </div>
                <div className="p-6">
                  <div className="text-[13px] font-light text-muted">GA4 sessions</div>
                  <div className="mt-2 font-heading text-[34px] font-bold text-ink tabular-nums">
                    {formatNumber(ga4.overview.sessions)}
                  </div>
                </div>
                <div className="p-6">
                  <div className="text-[13px] font-light text-muted">Engagement rate</div>
                  <div className="mt-2 font-heading text-[34px] font-bold text-ink tabular-nums">
                    {formatPercent(ga4.overview.engagementRatePct)}
                  </div>
                </div>
                <div className="p-6">
                  <div className="text-[13px] font-light text-muted">On site right now</div>
                  <div className="mt-2 flex items-center gap-2.5">
                    <span className="h-2.5 w-2.5 bg-emerald-400" />
                    <span className="font-heading text-[34px] font-bold text-ink tabular-nums">
                      {formatNumber(ga4.overview.realtimeUsers)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <section className="space-y-3">
                  <h2 className="font-heading text-[18px] font-semibold text-ink">
                    Acquisition channels
                  </h2>
                  <div className="crm-card overflow-hidden">
                    <ul className="divide-y divide-border">
                      {(ga4.channels ?? []).map((c) => (
                        <li
                          key={c.channel}
                          className="flex items-center justify-between px-6 py-4 text-[14.5px]"
                        >
                          <span className="font-medium text-ink">{c.channel}</span>
                          <span className="tabular-nums text-secondary">
                            <strong className="font-semibold text-ink">
                              {formatNumber(c.sessions)}
                            </strong>{" "}
                            sessions · {formatNumber(c.users)} users
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>

                <section className="space-y-3">
                  <h2 className="font-heading text-[18px] font-semibold text-ink">Top countries</h2>
                  <div className="crm-card overflow-hidden">
                    <ul className="divide-y divide-border">
                      {(ga4.countries ?? []).map((c) => (
                        <li
                          key={c.country}
                          className="flex items-center justify-between px-6 py-4 text-[14.5px]"
                        >
                          <span className="font-medium text-ink">{c.country}</span>
                          <span className="tabular-nums text-secondary">
                            <strong className="font-semibold text-ink">
                              {formatNumber(c.users)}
                            </strong>{" "}
                            users
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
