import Link from "next/link";
import {
  CaretRight,
  ChartLineUp,
  CheckCircle,
  CloudArrowUp,
  FileText,
  Funnel,
  Images,
  Tray,
} from "@phosphor-icons/react/dist/ssr";
import { cmsConfig } from "@cms-config";
import { getDashboardOverview } from "@/lib/dashboard-data";
import { formatNumber, formatPercent, formatRelativeDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TrafficTrendChart } from "@/components/dashboard/traffic-trend-chart";

export const dynamic = "force-dynamic";

const LEAD_STATUS_LABEL: Record<string, { label: string; square: string }> = {
  new: { label: "Unread", square: "bg-[#1350C6]" },
  contacted: { label: "Contacted", square: "bg-amber-400" },
  qualified: { label: "Qualified", square: "bg-sky-400" },
  won: { label: "Won", square: "bg-emerald-400" },
  lost: { label: "Closed", square: "bg-rose-400" },
};

export default function OverviewPage() {
  const { counts, dailySeries, recentLeads } = getDashboardOverview();

  let headline = `${cmsConfig.brand.domain} is up to date`;
  if (counts.newLeads > 0 && counts.pendingDrafts > 0) {
    headline = `You have ${counts.newLeads} ${counts.newLeads === 1 ? "new inquiry" : "new inquiries"} and ${counts.pendingDrafts} ${counts.pendingDrafts === 1 ? "unpublished change" : "unpublished changes"}`;
  } else if (counts.newLeads > 0) {
    headline = `You have ${counts.newLeads} ${counts.newLeads === 1 ? "new inquiry" : "new inquiries"} waiting for a reply`;
  } else if (counts.pendingDrafts > 0) {
    headline = `${counts.pendingDrafts} ${counts.pendingDrafts === 1 ? "saved draft is" : "saved drafts are"} ready to publish`;
  }

  const todoItems: Array<{
    key: string;
    href: string;
    icon: React.ReactNode;
    title: string;
    detail: string;
    actionLabel: string;
  }> = [];

  if (counts.newLeads > 0) {
    todoItems.push({
      key: "leads",
      href: "/leads",
      icon: <Tray size={20} weight="regular" className="text-ink" />,
      title:
        counts.newLeads === 1
          ? "1 prospective client waiting for a reply"
          : `${counts.newLeads} prospective clients waiting for a reply`,
      detail: "View their message, contact details, and the page they converted from.",
      actionLabel: "Open",
    });
  }

  if (counts.pendingDrafts > 0) {
    todoItems.push({
      key: "drafts",
      href: "/publish",
      icon: <CloudArrowUp size={20} weight="regular" className="text-ink" />,
      title:
        counts.pendingDrafts === 1
          ? "1 change saved in drafts"
          : `${counts.pendingDrafts} changes saved in drafts`,
      detail: `Review your edits side by side before publishing live to ${cmsConfig.brand.domain}.`,
      actionLabel: "Review",
    });
  }

  const quickSections = [
    {
      href: "/funnels",
      icon: <Funnel size={20} weight="regular" className="text-secondary" />,
      title: "Conversion funnels",
      desc: "See where you win and where visitors drop off between landing and submitting a form.",
    },
    {
      href: "/content/pages",
      icon: <FileText size={20} weight="regular" className="text-secondary" />,
      title: "Pages & copy",
      desc: "Update headlines, offers, and contact details without touching code.",
    },
    {
      href: "/analytics",
      icon: <ChartLineUp size={20} weight="regular" className="text-secondary" />,
      title: "Traffic analytics",
      desc: "Top pages, button clicks, form completion rates, and acquisition channels.",
    },
    {
      href: "/media",
      icon: <Images size={20} weight="regular" className="text-secondary" />,
      title: "Media library",
      desc: "All images and documents automatically optimized for fast page loads.",
    },
  ];

  return (
    <div className="space-y-9">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="max-w-2xl font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
          {headline}
        </h1>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <Link href="/content/pages">
            <Button variant="secondary" size="md">
              <FileText size={17} />
              <span>Edit website copy</span>
            </Button>
          </Link>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 space-y-3">
          <h2 className="font-heading text-[18px] font-semibold text-ink">Needs your attention</h2>
          <div className="crm-card overflow-hidden">
            {todoItems.length === 0 ? (
              <div className="flex items-center gap-3 px-6 py-5 text-[15px] text-emerald-300">
                <CheckCircle size={20} weight="fill" className="shrink-0" />
                <span>No unread leads and no unpublished changes.</span>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {todoItems.map((item) => (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      className="group flex flex-wrap items-center justify-between gap-4 px-6 py-5 hover:bg-subtle/60 transition-colors"
                    >
                      <div className="flex items-start gap-4 min-w-0 flex-1">
                        <span className="mt-0.5 shrink-0">{item.icon}</span>
                        <div className="min-w-0">
                          <div className="text-[15.5px] font-semibold text-ink">{item.title}</div>
                          <div className="mt-1 text-[14px] font-light text-secondary">
                            {item.detail}
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-[14px] font-medium text-secondary group-hover:text-ink transition-colors">
                        <span>{item.actionLabel}</span>
                        <CaretRight size={16} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 space-y-3">
          <h2 className="font-heading text-[18px] font-semibold text-ink">Website status</h2>
          <div className="crm-card p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2.5 text-[15px] font-semibold text-ink">
                <span className="h-2.5 w-2.5 bg-emerald-400" />
                Online
              </span>
              {counts.publishedVersion > 0 ? (
                <span className="text-[13.5px] font-light text-muted tabular-nums">
                  Version {counts.publishedVersion}
                </span>
              ) : null}
            </div>

            <p className="text-[14px] font-light text-secondary leading-relaxed">
              {counts.lastPublishedAt ? (
                <>
                  Last published:{" "}
                  <span className="font-medium text-ink">
                    {formatRelativeDate(counts.lastPublishedAt)}
                  </span>
                  {counts.lastPublishedBy ? ` by ${counts.lastPublishedBy}` : ""}.
                </>
              ) : (
                "No version has been published from this dashboard yet."
              )}
            </p>

            <div className="flex items-center justify-between pt-3.5 border-t border-border text-[14px]">
              <Link
                href="/publish"
                className="inline-flex items-center gap-1 font-medium text-ink hover:text-secondary transition-colors"
              >
                <span>History & rollback</span>
                <CaretRight size={15} />
              </Link>
              <span className="text-[13px] font-light text-muted">
                {counts.ga4Enabled ? "GA4 connected" : "Active"}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-heading text-[18px] font-semibold text-ink">
            Performance in the last 30 days
          </h2>
          <Link
            href="/analytics"
            className="inline-flex items-center gap-1 text-[14px] font-medium text-secondary hover:text-ink transition-colors"
          >
            <span>Open full report</span>
            <CaretRight size={15} />
          </Link>
        </div>

        <div className="crm-card overflow-hidden">
          <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x">
            <Link href="/analytics" className="block p-6 hover:bg-subtle/40 transition-colors">
              <div className="text-[13px] font-light text-muted">Unique visitors</div>
              <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                {formatNumber(counts.uniqueVisitors30d)}
              </div>
              <div className="mt-2.5 text-[13.5px] font-light text-secondary">
                People who visited your site
              </div>
            </Link>

            <Link href="/funnels" className="block p-6 hover:bg-subtle/40 transition-colors">
              <div className="text-[13px] font-light text-muted">Conversion rate</div>
              <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                {counts.primaryFunnel ? formatPercent(counts.primaryFunnel.conversionPct) : "0.0%"}
              </div>
              <div className="mt-2.5 truncate text-[13.5px] font-light text-secondary">
                {counts.primaryFunnel
                  ? `${formatNumber(counts.primaryFunnel.completed)} conversions from ${formatNumber(counts.primaryFunnel.entered)} visitors`
                  : "No funnel configured"}
              </div>
            </Link>

            <Link href="/leads" className="block p-6 hover:bg-subtle/40 transition-colors">
              <div className="text-[13px] font-light text-muted">Lead inquiries</div>
              <div className="mt-2 flex items-baseline gap-3">
                <span className="font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(counts.totalLeads)}
                </span>
                {counts.newLeads > 0 ? (
                  <span className="text-[13.5px] font-medium text-emerald-400">
                    {counts.newLeads} unread
                  </span>
                ) : null}
              </div>
              <div className="mt-2.5 text-[13.5px] font-light text-secondary">
                Submitted through website forms
              </div>
            </Link>

            <Link href="/publish" className="block p-6 hover:bg-subtle/40 transition-colors">
              <div className="text-[13px] font-light text-muted">Unpublished changes</div>
              <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                {formatNumber(counts.pendingDrafts)}
              </div>
              <div className="mt-2.5 text-[13.5px] font-light text-secondary">
                {counts.pendingDrafts > 0
                  ? "Saved in drafts, not live yet"
                  : "Live version is up to date"}
              </div>
            </Link>
          </div>

          <div className="border-t border-border px-6 pt-5 pb-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-[15px] font-medium text-ink">
                Daily traffic over the last 14 days
              </div>
              <div className="flex items-center gap-5 text-[13px] font-light text-secondary">
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 bg-[#1350C6]" />
                  Unique visitors
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="h-2.5 w-2.5 bg-emerald-400" />
                  Clicks & forms
                </span>
              </div>
            </div>
            <TrafficTrendChart
              data={dailySeries.map((d) => ({
                label: d.label,
                primary: d.visitors,
                secondary: d.interactions,
              }))}
            />
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-baseline justify-between">
            <h2 className="font-heading text-[18px] font-semibold text-ink">Latest inquiries</h2>
            <Link
              href="/leads"
              className="inline-flex items-center gap-1 text-[14px] font-medium text-secondary hover:text-ink transition-colors"
            >
              <span>View all inquiries</span>
              <CaretRight size={15} />
            </Link>
          </div>

          <div className="crm-card overflow-hidden">
            {recentLeads.length === 0 ? (
              <div className="px-6 py-10 text-center text-[14.5px] font-light text-secondary">
                No inquiries received from your website forms yet.
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {recentLeads.map((lead) => {
                  const st = LEAD_STATUS_LABEL[lead.status] ?? {
                    label: lead.status,
                    square: "bg-muted",
                  };
                  return (
                    <li key={lead.id}>
                      <Link
                        href="/leads"
                        className="flex items-center justify-between gap-4 px-6 py-4 hover:bg-subtle/60 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[15px] font-medium text-ink">
                            {lead.name}
                          </div>
                          <div className="mt-0.5 truncate text-[13.5px] font-light text-secondary">
                            {lead.subtitle}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-4 text-[13.5px]">
                          <span className="inline-flex items-center gap-2 text-secondary">
                            <span className={`h-2 w-2 ${st.square}`} />
                            {st.label}
                          </span>
                          <span className="hidden sm:inline font-light text-muted tabular-nums">
                            {formatRelativeDate(lead.createdAt)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-3">
          <h2 className="font-heading text-[18px] font-semibold text-ink">Quick links</h2>
          <div className="crm-card overflow-hidden">
            <ul className="divide-y divide-border">
              {quickSections.map((sec) => (
                <li key={sec.href}>
                  <Link
                    href={sec.href}
                    className="flex items-center gap-4 px-6 py-4 hover:bg-subtle/60 transition-colors"
                  >
                    <span className="shrink-0">{sec.icon}</span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[15px] font-medium text-ink">{sec.title}</div>
                      <div className="mt-0.5 text-[13.5px] font-light text-secondary">
                        {sec.desc}
                      </div>
                    </div>
                    <CaretRight size={17} className="shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
