"use client";

import * as React from "react";
import {
  Clock,
  DeviceMobile,
  Desktop,
  DeviceTablet,
  Funnel,
  Globe,
  Plus,
  SlidersHorizontal,
  Trash,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import type {
  AnalyticsEventType,
  FunnelEvaluation,
  FunnelStep,
} from "@/lib/analytics/funnel-engine";
import { Button } from "@/components/ui/button";
import { Input, Label, Skeleton } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { DEVICE_NAMES, SOURCE_LABELS } from "@/lib/labels";
import { formatNumber, formatPercent } from "@/lib/utils";
import type { InitialFunnelsPayload } from "@/lib/dashboard-data";

interface SavedFunnel {
  id: string;
  name: string;
  description: string;
  steps: FunnelStep[];
  windowHours: number;
  isPrimary: boolean;
}

const DEVICE_ICONS: Record<string, React.ReactNode> = {
  desktop: <Desktop size={17} weight="regular" />,
  mobile: <DeviceMobile size={17} weight="regular" />,
  tablet: <DeviceTablet size={17} weight="regular" />,
};

function formatDuration(sec: number | null): string {
  if (sec === null) return "";
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function FunnelsClient({
  canManage,
  initialData,
}: {
  canManage: boolean;
  initialData: InitialFunnelsPayload;
}) {
  const [funnels, setFunnels] = React.useState<SavedFunnel[]>(initialData.funnels);
  const [activeId, setActiveId] = React.useState<string>(initialData.activeId);
  const [evaluation, setEvaluation] = React.useState<FunnelEvaluation | null>(
    initialData.evaluation,
  );
  const [days, setDays] = React.useState(30);
  const [loading, setLoading] = React.useState(false);

  const [configOpen, setConfigOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | undefined>(undefined);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [windowHours, setWindowHours] = React.useState(24);
  const [steps, setSteps] = React.useState<FunnelStep[]>([
    { id: "s1", label: "Page visit", eventType: "pageview", path: "/" },
    { id: "s2", label: "Button click", eventType: "click", target: "cta_request_quote" },
    { id: "s3", label: "Form submitted", eventType: "form_submit", target: "quote" },
  ]);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const isFirstMount = React.useRef(true);

  const load = React.useCallback(
    async (signal?: AbortSignal, overrideId?: string) => {
      setLoading(true);
      try {
        const sp = new URLSearchParams({ days: String(days) });
        const targetId = overrideId !== undefined ? overrideId : activeId;
        if (targetId) sp.set("id", targetId);
        const res = await fetch(`/api/admin/funnels?${sp.toString()}`, { signal });
        if (res.ok && !signal?.aborted) {
          const data = await res.json();
          setFunnels(data.funnels ?? []);
          setEvaluation(data.evaluation ?? null);
          if (!targetId && data.activeFunnel?.id) {
            setActiveId(data.activeFunnel.id);
          }
        }
      } catch {
        // Ignore aborted requests
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [days, activeId],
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

  const activeFunnel = funnels.find((f) => f.id === activeId) ?? funnels[0] ?? null;

  const biggestLeak = React.useMemo(() => {
    if (!evaluation || evaluation.steps.length < 2) return null;
    let worst = evaluation.steps[1];
    for (const st of evaluation.steps.slice(1)) {
      if (st.dropOffPct > worst.dropOffPct) worst = st;
    }
    return worst.dropOffCount > 0 ? worst : null;
  }, [evaluation]);

  function openConfigForNew() {
    setEditingId(undefined);
    setName("");
    setDescription("");
    setWindowHours(24);
    setSteps([
      { id: "s1", label: "Visited Home", eventType: "pageview", path: "/" },
      { id: "s2", label: "Clicked Request Quote", eventType: "click", target: "cta_request_quote" },
      { id: "s3", label: "Submitted Form", eventType: "form_submit", target: "quote" },
    ]);
    setError(null);
    setConfigOpen(true);
  }

  function openConfigForActive() {
    if (!activeFunnel) {
      openConfigForNew();
      return;
    }
    setEditingId(activeFunnel.id);
    setName(activeFunnel.name);
    setDescription(activeFunnel.description);
    setWindowHours(activeFunnel.windowHours);
    setSteps(activeFunnel.steps);
    setError(null);
    setConfigOpen(true);
  }

  function addStep() {
    setSteps((prev) => [
      ...prev,
      { id: `s${Date.now()}`, label: `Step ${prev.length + 1}`, eventType: "click", target: "" },
    ]);
  }

  function updateStep(index: number, patch: Partial<FunnelStep>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
  }

  function removeStep(index: number) {
    if (steps.length <= 2) return;
    setSteps((prev) => prev.filter((_, i) => i !== index));
  }

  async function saveFunnel(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/funnels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingId,
          name,
          description,
          windowHours,
          isPrimary: editingId ? activeFunnel?.isPrimary : funnels.length === 0,
          steps,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not save funnel configuration.");
        return;
      }
      setConfigOpen(false);
      if (data.id === activeId) {
        void load(undefined, data.id);
      } else {
        setActiveId(data.id);
      }
    } finally {
      setSaving(false);
    }
  }

  async function deleteActiveFunnel() {
    if (!activeFunnel) return;
    if (!window.confirm(`Delete funnel "${activeFunnel.name}"?`)) return;
    const res = await fetch("/api/admin/funnels", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: activeFunnel.id }),
    });
    if (res.ok) {
      setConfigOpen(false);
      setActiveId("");
      void load(undefined, "");
    }
  }

  const headline =
    evaluation && evaluation.totalEntered > 0
      ? `${formatNumber(evaluation.totalCompleted)} of ${formatNumber(evaluation.totalEntered)} visitors completed the journey (${formatPercent(evaluation.overallConversionPct)})`
      : "How visitors turn into leads";

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-5 border-b border-border pb-6 sm:pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl">
          <h1 className="font-heading text-[24px] font-bold leading-[1.18] text-ink sm:text-[32px]">
            {headline}
          </h1>
          {activeFunnel?.description ? (
            <p className="mt-2 text-[14.5px] sm:text-[15px] font-light text-secondary">
              {activeFunnel.description}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex flex-1 sm:flex-none border border-border bg-surface"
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
                className={`flex-1 sm:flex-none h-10 px-3 sm:px-4 text-[13.5px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  days === item.d
                    ? "bg-[var(--brand-accent)] text-[#F4F5F6]"
                    : "text-secondary hover:bg-subtle hover:text-ink"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {canManage ? (
            <Button variant="secondary" size="md" onClick={openConfigForActive}>
              <SlidersHorizontal size={17} />
              <span>Manage</span>
            </Button>
          ) : null}
        </div>
      </div>

      {funnels.length > 1 ? (
        <div className="flex flex-nowrap items-center gap-6 overflow-x-auto border-b border-border">
          {funnels.map((f) => {
            const active = activeFunnel?.id === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setActiveId(f.id)}
                className={`relative shrink-0 whitespace-nowrap pb-3.5 text-[14.5px] sm:text-[15px] transition-colors cursor-pointer ${
                  active ? "font-semibold text-ink" : "font-normal text-secondary hover:text-ink"
                }`}
              >
                {f.name}
                {active ? (
                  <span className="absolute inset-x-0 -bottom-px h-[2px] bg-[#1350C6]" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {loading && !evaluation ? (
        <div className="crm-card p-6 space-y-5">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-4/5" />
          <Skeleton className="h-16 w-3/5" />
        </div>
      ) : !activeFunnel || !evaluation ? (
        <div className="crm-card p-10 text-center space-y-3">
          <Funnel size={28} className="mx-auto text-muted" />
          <h2 className="font-heading text-[18px] font-semibold text-ink">
            No funnels configured yet
          </h2>
          <p className="mx-auto max-w-md text-[14.5px] font-light text-secondary">
            Conversion funnels will appear here once configured for your website.
          </p>
          {canManage ? (
            <div className="pt-2">
              <Button onClick={openConfigForNew}>
                <Plus size={16} weight="bold" />
                <span>Create first funnel</span>
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-8">
          <div className="crm-card overflow-hidden">
            <div className="grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Entered funnel</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(evaluation.totalEntered)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Unique visitors in the last {days} days
                </div>
              </div>

              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Completed</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatNumber(evaluation.totalCompleted)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Reached the final step
                </div>
              </div>

              <div className="p-6">
                <div className="text-[13px] font-light text-muted">Overall conversion</div>
                <div className="mt-2 font-heading text-[34px] font-bold leading-none text-ink tabular-nums">
                  {formatPercent(evaluation.overallConversionPct)}
                </div>
                <div className="mt-2 text-[13.5px] font-light text-secondary">
                  Of everyone who entered at step 1
                </div>
              </div>
            </div>

            {biggestLeak ? (
              <div className="flex flex-wrap items-center gap-3 border-t border-border bg-subtle/45 px-6 py-4 text-[14px]">
                <WarningCircle size={19} weight="regular" className="shrink-0 text-amber-400" />
                <span className="font-light text-secondary">
                  Biggest drop-off happens before{" "}
                  <strong className="font-semibold text-ink">{biggestLeak.label}</strong>:{" "}
                  <strong className="font-semibold text-ink tabular-nums">
                    {formatNumber(biggestLeak.dropOffCount)} visitors (
                    {formatPercent(biggestLeak.dropOffPct)})
                  </strong>{" "}
                  stopped at this step.
                </span>
              </div>
            ) : null}

            <ol className="divide-y divide-border border-t border-border">
              {evaluation.steps.map((step, idx) => {
                const barWidth = Math.max(step.sessions > 0 ? 2 : 0, step.conversionFromStartPct);
                return (
                  <li key={step.stepId} className="px-6 py-6 space-y-3.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-4">
                      <div className="flex items-baseline gap-3.5">
                        <span className="font-heading text-[14px] font-semibold text-muted tabular-nums">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                        <span className="font-heading text-[18px] font-semibold text-ink">
                          {step.label}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-4 tabular-nums">
                        <span className="font-heading text-[24px] font-bold text-ink">
                          {formatNumber(step.sessions)}
                        </span>
                        <span className="text-[14px] font-medium text-secondary">
                          {formatPercent(step.conversionFromStartPct)}
                        </span>
                      </div>
                    </div>

                    <div className="h-3 w-full bg-canvas border border-border">
                      <div
                        className="h-full bg-[#1350C6] transition-all duration-300"
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>

                    {idx > 0 ? (
                      <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-[13.5px] font-light text-secondary">
                        <span>
                          Continued from previous step:{" "}
                          <strong className="font-medium text-ink tabular-nums">
                            {formatPercent(step.conversionFromPrevPct)}
                          </strong>
                        </span>
                        <span>
                          Dropped off:{" "}
                          <strong className="font-medium text-rose-300 tabular-nums">
                            {formatNumber(step.dropOffCount)} ({formatPercent(step.dropOffPct)})
                          </strong>
                        </span>
                        {step.medianSecondsFromPrev !== null ? (
                          <span className="inline-flex items-center gap-1.5 text-muted">
                            <Clock size={14} />
                            Median time: {formatDuration(step.medianSecondsFromPrev)}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <div className="text-[13.5px] font-light text-muted">Journey entry point</div>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-3">
              <h2 className="font-heading text-[18px] font-semibold text-ink">
                Conversion by channel
              </h2>
              <div className="crm-card overflow-hidden">
                {evaluation.byUtmSource.length === 0 ? (
                  <p className="p-6 text-[14px] font-light text-secondary">
                    Not enough data in this period.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {evaluation.byUtmSource.map((u) => (
                      <li key={u.source} className="px-6 py-4 space-y-2">
                        <div className="flex items-center justify-between gap-4 text-[14.5px]">
                          <span className="inline-flex items-center gap-2.5 font-medium text-ink">
                            <Globe size={17} className="text-muted" />
                            {SOURCE_LABELS[u.source] ?? u.source}
                          </span>
                          <span className="tabular-nums">
                            <strong className="font-semibold text-ink">
                              {formatPercent(u.ratePct)}
                            </strong>
                            <span className="ml-2 text-[13px] font-light text-muted">
                              ({u.completed} of {u.entered})
                            </span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-canvas">
                          <div
                            className="h-full bg-[#1350C6]"
                            style={{
                              width: `${Math.min(100, Math.max(u.ratePct > 0 ? 3 : 0, u.ratePct * 3))}%`,
                            }}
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
                Mobile vs. desktop
              </h2>
              <div className="crm-card overflow-hidden">
                {evaluation.byDevice.length === 0 ? (
                  <p className="p-6 text-[14px] font-light text-secondary">
                    Not enough data in this period.
                  </p>
                ) : (
                  <ul className="divide-y divide-border">
                    {evaluation.byDevice.map((d) => {
                      const label = DEVICE_NAMES[d.device] ?? d.device;
                      const icon = DEVICE_ICONS[d.device] ?? <Desktop size={17} />;
                      return (
                        <li key={d.device} className="px-6 py-4 space-y-2">
                          <div className="flex items-center justify-between gap-4 text-[14.5px]">
                            <span className="inline-flex items-center gap-2.5 font-medium text-ink">
                              <span className="text-muted">{icon}</span>
                              {label}
                            </span>
                            <span className="tabular-nums">
                              <strong className="font-semibold text-ink">
                                {formatPercent(d.ratePct)}
                              </strong>
                              <span className="ml-2 text-[13px] font-light text-muted">
                                ({d.completed} of {d.entered})
                              </span>
                            </span>
                          </div>
                          <div className="h-1.5 w-full bg-canvas">
                            <div
                              className="h-full bg-[#1350C6]"
                              style={{
                                width: `${Math.min(100, Math.max(d.ratePct > 0 ? 3 : 0, d.ratePct * 3))}%`,
                              }}
                            />
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {configOpen && canManage ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setConfigOpen(false)}
          />
          <aside className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-border bg-surface shadow-[0_2.8px_2.2px_rgba(0,0,0,0.08),0_22.3px_17.9px_rgba(0,0,0,0.22),0_100px_80px_rgba(0,0,0,0.45)]">
            <div className="flex items-center justify-between border-b border-border px-6 py-5">
              <div>
                <h2 className="font-heading text-[18px] font-semibold text-ink">
                  {editingId ? "Edit funnel configuration" : "Add new funnel"}
                </h2>
                <p className="mt-0.5 text-[13.5px] font-light text-secondary">
                  Admin setup drawer (hidden from view-only users).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setConfigOpen(false)}
                aria-label="Close"
                className="flex h-9 w-9 items-center justify-center text-secondary hover:bg-subtle hover:text-ink cursor-pointer"
              >
                <X size={19} />
              </button>
            </div>

            <form
              onSubmit={saveFunnel}
              className="flex flex-1 flex-col overflow-y-auto px-6 py-6 space-y-5"
            >
              <div className="flex items-center justify-between border-b border-border pb-4">
                <span className="text-[13.5px] font-light text-secondary">
                  {editingId ? "Editing selected funnel." : "Creating a new funnel."}
                </span>
                {editingId ? (
                  <Button type="button" variant="secondary" size="sm" onClick={openConfigForNew}>
                    <Plus size={15} />
                    <span>Create another</span>
                  </Button>
                ) : null}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <Label htmlFor="fnl-name">Display name</Label>
                  <Input
                    id="fnl-name"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Quote Request Funnel"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="fnl-win">Window (hours)</Label>
                  <Input
                    id="fnl-win"
                    type="number"
                    min={1}
                    max={720}
                    value={windowHours}
                    onChange={(e) => setWindowHours(Number(e.target.value))}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fnl-desc">Short description</Label>
                <Input
                  id="fnl-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="e.g. From first landing to quote form submission."
                />
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label>Funnel steps ({steps.length})</Label>
                  <Button type="button" variant="secondary" size="sm" onClick={addStep}>
                    <Plus size={14} />
                    <span>Add step</span>
                  </Button>
                </div>

                <div className="divide-y divide-border border border-border bg-canvas">
                  {steps.map((step, i) => (
                    <div key={step.id} className="p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-heading text-[13px] font-semibold text-muted">
                          Step {String(i + 1).padStart(2, "0")}
                        </span>
                        <button
                          type="button"
                          disabled={steps.length <= 2}
                          onClick={() => removeStep(i)}
                          aria-label="Remove step"
                          className="text-muted hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                        >
                          <Trash size={15} />
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <Input
                          value={step.label}
                          onChange={(e) => updateStep(i, { label: e.target.value })}
                          placeholder="Client-facing label"
                          required
                        />
                        <Select
                          value={step.eventType}
                          onChange={(e) =>
                            updateStep(i, {
                              eventType: e.target.value as AnalyticsEventType,
                            })
                          }
                        >
                          <option value="pageview">Page visit</option>
                          <option value="click">Button click</option>
                          <option value="form_start">Form start</option>
                          <option value="form_submit">Form submit</option>
                          <option value="custom">Custom event</option>
                        </Select>
                        <Input
                          value={step.path ?? ""}
                          onChange={(e) => updateStep(i, { path: e.target.value })}
                          placeholder="Path (e.g. /services)"
                        />
                        <Input
                          value={step.target ?? ""}
                          onChange={(e) => updateStep(i, { target: e.target.value })}
                          placeholder="Target button / form slug"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {error ? (
                <div className="border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-300">
                  {error}
                </div>
              ) : null}

              <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-5">
                {editingId ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void deleteActiveFunnel()}
                    className="text-rose-400 hover:text-rose-300"
                  >
                    <Trash size={15} />
                    <span>Delete funnel</span>
                  </Button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2.5">
                  <Button type="button" variant="secondary" onClick={() => setConfigOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? "Saving..." : "Save funnel"}
                  </Button>
                </div>
              </div>
            </form>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
