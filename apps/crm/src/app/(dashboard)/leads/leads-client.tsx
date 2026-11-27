"use client";

import * as React from "react";
import {
  ArrowLeft,
  Check,
  DownloadSimple,
  EnvelopeSimple,
  Path,
  Phone,
  Trash,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/input";
import { humanizeTarget, PAGE_LABELS } from "@/lib/labels";
import { formatRelativeDate, formatTimeShort } from "@/lib/utils";
import type { InitialJourneyEvent, InitialLeadRow } from "@/lib/dashboard-data";

type LeadItem = InitialLeadRow;
type JourneyEvent = InitialJourneyEvent;

const STATUS_TABS = [
  { value: "", label: "All" },
  { value: "new", label: "Unread" },
  { value: "contacted", label: "Contacted" },
  { value: "qualified", label: "Qualified" },
  { value: "won", label: "Won" },
  { value: "lost", label: "Closed" },
];

const STATUS_META: Record<string, { label: string; square: string }> = {
  new: { label: "Unread", square: "bg-[#1350C6]" },
  contacted: { label: "Contacted", square: "bg-amber-400" },
  qualified: { label: "Qualified", square: "bg-sky-400" },
  won: { label: "Won", square: "bg-emerald-400" },
  lost: { label: "Closed", square: "bg-rose-400" },
  spam: { label: "Spam", square: "bg-muted" },
};

const FIELD_LABELS: Record<string, string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  company: "Company",
  budget: "Estimated budget",
  details: "Project details",
  message: "Message",
};

function describeJourneyStep(ev: JourneyEvent): string {
  const cleanPage = PAGE_LABELS[ev.path] ?? ev.path;
  const cleanTarget = humanizeTarget(ev.target);

  if (ev.eventType === "pageview") return `Visited ${cleanPage}`;
  if (ev.eventType === "click") return `Clicked "${cleanTarget}"`;
  if (ev.eventType === "form_start") return `Started filling out the form`;
  if (ev.eventType === "form_submit") return `Submitted the inquiry`;
  return cleanTarget || cleanPage;
}

export function LeadsClient({
  initialLeads,
  initialJourney,
}: {
  initialLeads: LeadItem[];
  initialJourney: JourneyEvent[];
}) {
  const [leads, setLeads] = React.useState<LeadItem[]>(initialLeads);
  const [loading, setLoading] = React.useState(false);
  const [statusFilter, setStatusFilter] = React.useState("");
  const [selected, setSelected] = React.useState<LeadItem | null>(initialLeads[0] ?? null);
  const [mobileDetailOpen, setMobileDetailOpen] = React.useState(false);
  const [journey, setJourney] = React.useState<JourneyEvent[]>(initialJourney);
  const [notes, setNotes] = React.useState(initialLeads[0]?.notes ?? "");
  const [notesSaved, setNotesSaved] = React.useState(false);
  const isFirstMount = React.useRef(true);
  const selectedIdRef = React.useRef<string | null>(initialLeads[0]?.id ?? null);
  const journeyCtrlRef = React.useRef<AbortController | null>(null);

  const fetchJourneyFor = React.useCallback(async (leadId: string) => {
    journeyCtrlRef.current?.abort();
    const ctrl = new AbortController();
    journeyCtrlRef.current = ctrl;
    try {
      const res = await fetch(`/api/admin/leads?journeyFor=${encodeURIComponent(leadId)}`, {
        signal: ctrl.signal,
      });
      if (res.ok && !ctrl.signal.aborted) {
        const data = await res.json();
        setJourney(data.journey ?? []);
      }
    } catch {
      // Ignore aborted requests
    }
  }, []);

  const selectLead = React.useCallback(
    (lead: LeadItem, openMobile = true) => {
      selectedIdRef.current = lead.id;
      setSelected(lead);
      if (openMobile) setMobileDetailOpen(true);
      setNotes(lead.notes);
      setNotesSaved(false);
      void fetchJourneyFor(lead.id);
    },
    [fetchJourneyFor],
  );

  const load = React.useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams();
        if (statusFilter) sp.set("status", statusFilter);
        const res = await fetch(`/api/admin/leads?${sp.toString()}`, { signal });
        if (res.ok && !signal?.aborted) {
          const data = await res.json();
          const list = (data.leads ?? []) as LeadItem[];
          setLeads(list);
          if (list.length > 0) {
            const match = selectedIdRef.current
              ? list.find((l) => l.id === selectedIdRef.current)
              : null;
            const next = match ?? list[0];
            selectedIdRef.current = next.id;
            setSelected(next);
            setNotes(next.notes);
            void fetchJourneyFor(next.id);
          } else {
            selectedIdRef.current = null;
            setSelected(null);
            setJourney([]);
          }
        }
      } catch {
        // Ignore aborted requests
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [statusFilter, fetchJourneyFor],
  );

  React.useEffect(() => {
    if (isFirstMount.current) {
      isFirstMount.current = false;
      return;
    }
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  React.useEffect(() => () => journeyCtrlRef.current?.abort(), []);

  async function updateLead(id: string, patch: { status?: string; notes?: string }) {
    const res = await fetch("/api/admin/leads", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...patch }),
    });
    if (res.ok) {
      if (patch.notes !== undefined) {
        setNotesSaved(true);
        setTimeout(() => setNotesSaved(false), 2000);
      }
      await load();
    }
  }

  async function gdprDelete(id: string) {
    if (!window.confirm("Permanently delete this person's data (GDPR erasure request)?")) return;
    const res = await fetch("/api/admin/leads", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (res.ok) {
      setSelected(null);
      await load();
    }
  }

  const unreadCount = leads.filter((l) => l.status === "new").length;
  const headline =
    statusFilter === ""
      ? unreadCount > 0
        ? `${leads.length} inquiries received, ${unreadCount} waiting for a reply`
        : `${leads.length} inquiries received`
      : `${leads.length} inquiries in this category`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
          {headline}
        </h1>
        <a href="/api/admin/leads?format=csv">
          <Button variant="secondary" size="md">
            <DownloadSimple size={17} />
            <span>Export CSV</span>
          </Button>
        </a>
      </div>

      <div className="flex flex-nowrap items-center gap-6 overflow-x-auto border-b border-border">
        {STATUS_TABS.map((tab) => {
          const active = statusFilter === tab.value;
          return (
            <button
              key={tab.value || "all"}
              type="button"
              onClick={() => {
                setStatusFilter(tab.value);
                setMobileDetailOpen(false);
              }}
              className={`relative shrink-0 whitespace-nowrap pb-3.5 text-[14.5px] transition-colors cursor-pointer ${
                active ? "font-semibold text-ink" : "font-normal text-secondary hover:text-ink"
              }`}
            >
              {tab.label}
              {active ? (
                <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#1350C6]" />
              ) : null}
            </button>
          );
        })}
      </div>

      {loading && leads.length === 0 ? (
        <div className="crm-card p-6 space-y-4">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : leads.length === 0 ? (
        <div className="crm-card p-10 text-center text-[15px] font-light text-secondary">
          No inquiries in this category yet.
        </div>
      ) : (
        <div className="crm-card grid grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-y-0 lg:divide-x">
          <div
            className={`${
              mobileDetailOpen ? "hidden lg:block" : "block"
            } lg:col-span-5 divide-y divide-border`}
          >
            {leads.map((lead) => {
              const title =
                lead.data.name || lead.data.email || Object.values(lead.data)[0] || "Visitor";
              const sub = lead.data.company || lead.data.email || lead.data.phone || "";
              const active = selected?.id === lead.id;
              const st = STATUS_META[lead.status] ?? { label: lead.status, square: "bg-muted" };

              return (
                <button
                  key={lead.id}
                  type="button"
                  onClick={() => selectLead(lead)}
                  className={`flex w-full items-start justify-between gap-3 px-5 py-4 text-left transition-colors cursor-pointer ${
                    active ? "bg-subtle" : "hover:bg-subtle/45"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <span className={`h-2 w-2 shrink-0 ${st.square}`} />
                      <span className="truncate text-[15px] font-semibold text-ink">{title}</span>
                    </div>
                    {sub ? (
                      <div className="mt-1 truncate pl-4.5 text-[13.5px] font-light text-secondary">
                        {sub}
                      </div>
                    ) : null}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-[12.5px] font-light text-muted tabular-nums">
                      {formatRelativeDate(lead.createdAt)}
                    </div>
                    <div className="mt-1 text-[12px] font-medium text-secondary">{st.label}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div
            className={`${
              mobileDetailOpen ? "block" : "hidden lg:block"
            } lg:col-span-7 p-5 sm:p-6 lg:p-8`}
          >
            {selected ? (
              <div className="space-y-6 sm:space-y-7">
                <button
                  type="button"
                  onClick={() => setMobileDetailOpen(false)}
                  className="inline-flex lg:hidden items-center gap-2 text-[14px] font-medium text-secondary hover:text-ink cursor-pointer"
                >
                  <ArrowLeft size={16} />
                  <span>Back to inbox</span>
                </button>

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
                  <div>
                    <h2 className="font-heading text-[22px] font-bold text-ink">
                      {selected.data.name || selected.data.email || "Visitor"}
                    </h2>
                    <div className="mt-2 flex flex-wrap items-center gap-4 text-[14px] text-secondary">
                      {selected.data.email ? (
                        <a
                          href={`mailto:${selected.data.email}`}
                          className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
                        >
                          <EnvelopeSimple size={16} />
                          <span>{selected.data.email}</span>
                        </a>
                      ) : null}
                      {selected.data.phone ? (
                        <a
                          href={`tel:${selected.data.phone}`}
                          className="inline-flex items-center gap-1.5 hover:text-ink transition-colors"
                        >
                          <Phone size={16} />
                          <span>{selected.data.phone}</span>
                        </a>
                      ) : null}
                    </div>
                  </div>

                  <div className="text-right text-[13px] font-light text-muted">
                    <div>{formatRelativeDate(selected.createdAt)}</div>
                    {selected.utmSource ? (
                      <div className="mt-0.5 text-secondary">
                        Source: {selected.utmSource}
                        {selected.utmCampaign ? ` · ${selected.utmCampaign}` : ""}
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[13px] font-light text-muted">Pipeline status</div>
                  <div className="flex flex-wrap border border-border bg-canvas">
                    {(["new", "contacted", "qualified", "won", "lost"] as const).map((s) => {
                      const active = selected.status === s;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => void updateLead(selected.id, { status: s })}
                          className={`flex-1 min-w-[92px] h-10 px-3 text-[13.5px] font-medium transition-colors cursor-pointer ${
                            active
                              ? "bg-[#1350C6] text-[#F4F5F6]"
                              : "text-secondary hover:bg-subtle hover:text-ink"
                          }`}
                        >
                          {STATUS_META[s].label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="divide-y divide-border border border-border bg-canvas">
                  {Object.entries(selected.data)
                    .filter(([, v]) => v && v.trim() !== "")
                    .map(([k, v]) => (
                      <div key={k} className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-3">
                        <div className="text-[13.5px] font-light text-muted">
                          {FIELD_LABELS[k] ?? k}
                        </div>
                        <div className="sm:col-span-2 text-[14.5px] text-ink leading-relaxed break-words">
                          {v}
                        </div>
                      </div>
                    ))}
                </div>

                <div className="space-y-2.5">
                  <label htmlFor="lead-notes" className="block text-[13.5px] font-medium text-ink">
                    Internal notes
                  </label>
                  <textarea
                    id="lead-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Add call notes or follow-up details..."
                    className="w-full rounded-none border border-border bg-canvas p-3.5 text-[14.5px] text-ink placeholder:text-muted focus:border-[#1350C6] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void updateLead(selected.id, { notes })}
                    >
                      {notesSaved ? <Check size={15} /> : null}
                      <span>{notesSaved ? "Saved" : "Save note"}</span>
                    </Button>
                    <button
                      type="button"
                      onClick={() => void gdprDelete(selected.id)}
                      className="inline-flex items-center gap-1.5 text-[13px] font-normal text-muted hover:text-rose-400 transition-colors cursor-pointer"
                    >
                      <Trash size={14} />
                      <span>Delete data (GDPR)</span>
                    </button>
                  </div>
                </div>

                <div className="border-t border-border pt-6 space-y-3">
                  <div className="flex items-center gap-2 text-[15px] font-semibold text-ink">
                    <Path size={18} className="text-secondary" />
                    <span>Customer journey before submitting</span>
                  </div>
                  {journey.length === 0 ? (
                    <p className="text-[14px] font-light text-muted">
                      No earlier browsing activity recorded in the same session.
                    </p>
                  ) : (
                    <ol className="space-y-2.5 border-l border-border pl-4">
                      {journey.map((ev, idx) => (
                        <li
                          key={ev.id}
                          className="flex items-baseline justify-between gap-4 text-[14px]"
                        >
                          <span className="text-ink">
                            <span className="mr-2 font-light text-muted tabular-nums">
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            {describeJourneyStep(ev)}
                          </span>
                          <span className="shrink-0 text-[12.5px] font-light text-muted tabular-nums">
                            {formatTimeShort(ev.createdAt)}
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
