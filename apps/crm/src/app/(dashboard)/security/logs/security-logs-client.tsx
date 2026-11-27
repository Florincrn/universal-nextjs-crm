"use client";

import * as React from "react";
import {
  CheckCircle,
  DownloadSimple,
  MagnifyingGlass,
  ShieldCheck,
  ShieldWarning,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatRelativeDate } from "@/lib/utils";

interface SecurityLogItem {
  id: number;
  timestamp: number;
  severity: "info" | "warning" | "critical";
  category: string;
  action: string;
  actorEmail: string | null;
  ipAddress: string | null;
  resourceType: string | null;
  resourceId: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  metadataJson: string | null;
  prevHash: string;
  entryHash: string;
}

const SEVERITY_META: Record<string, { label: string; square: string }> = {
  info: { label: "Info", square: "bg-secondary" },
  warning: { label: "Warning", square: "bg-amber-400" },
  critical: { label: "Critical", square: "bg-rose-500" },
};

export function SecurityLogsClient() {
  const [items, setItems] = React.useState<SecurityLogItem[]>([]);
  const [total, setTotal] = React.useState(0);
  const [severity, setSeverity] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [q, setQ] = React.useState("");
  const [debouncedQ, setDebouncedQ] = React.useState("");
  const [expandedId, setExpandedId] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [verifying, setVerifying] = React.useState(false);
  const [chainStatus, setChainStatus] = React.useState<{
    valid: boolean;
    totalChecked: number;
    brokenAtId: number | null;
    reason: string | null;
  } | null>(null);

  React.useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQ(q.trim()), 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const loadLogs = React.useCallback(
    async (opts?: { offset?: number; append?: boolean; signal?: AbortSignal }) => {
      const offset = opts?.offset ?? 0;
      const append = opts?.append ?? false;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const sp = new URLSearchParams();
        if (severity) sp.set("severity", severity);
        if (category) sp.set("category", category);
        if (debouncedQ) sp.set("q", debouncedQ);
        sp.set("limit", "100");
        sp.set("offset", String(offset));
        const res = await fetch(`/api/admin/security-logs?${sp.toString()}`, {
          signal: opts?.signal,
        });
        if (res.ok && !opts?.signal?.aborted) {
          const data = await res.json();
          const next = (data.items ?? []) as SecurityLogItem[];
          setItems((prev) => (append ? [...prev, ...next] : next));
          setTotal(data.total ?? 0);
        }
      } catch {
        // Ignore aborted requests
      } finally {
        if (!opts?.signal?.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [severity, category, debouncedQ],
  );

  React.useEffect(() => {
    const ctrl = new AbortController();
    void loadLogs({ offset: 0, append: false, signal: ctrl.signal });
    return () => ctrl.abort();
  }, [loadLogs]);

  async function verifyChain() {
    setVerifying(true);
    try {
      const res = await fetch("/api/admin/security-logs/verify", { method: "POST" });
      if (res.ok) {
        const data = await res.json();
        setChainStatus(data);
        void loadLogs();
      }
    } finally {
      setVerifying(false);
    }
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
            Security & Activity Log
          </h1>
          <p className="mt-2 text-[15px] font-light text-secondary">
            {total} events recorded in an append-only tamper-evident hash chain.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a href="/api/admin/security-logs/export?format=csv">
            <Button variant="secondary" size="md">
              <DownloadSimple size={16} />
              <span>Export CSV</span>
            </Button>
          </a>
          <a href="/api/admin/security-logs/export?format=json">
            <Button variant="secondary" size="md">
              <DownloadSimple size={16} />
              <span>Export JSON</span>
            </Button>
          </a>
          <Button variant="primary" size="md" onClick={verifyChain} disabled={verifying}>
            <ShieldCheck size={17} weight="bold" />
            <span>{verifying ? "Verifying..." : "Verify integrity"}</span>
          </Button>
        </div>
      </div>

      {chainStatus ? (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 border px-5 py-4 text-[14px] ${
            chainStatus.valid
              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/45 bg-rose-500/10 text-rose-300"
          }`}
        >
          <div className="flex items-center gap-3">
            {chainStatus.valid ? (
              <CheckCircle size={20} weight="fill" />
            ) : (
              <ShieldWarning size={20} weight="fill" />
            )}
            <span>
              {chainStatus.valid
                ? `Integrity verified: all ${chainStatus.totalChecked} entries are intact.`
                : `Integrity alert: ${chainStatus.reason ?? `tampering detected at #${chainStatus.brokenAtId}`}`}
            </span>
          </div>
          <span className="font-semibold text-[13.5px]">
            {chainStatus.valid ? "Valid" : "Compromised"}
          </span>
        </div>
      ) : null}

      <div className="crm-card">
        <div className="flex flex-col gap-3 border-b border-border p-4 sm:p-5 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search by action, email, or IP..."
              className="pl-10 h-10"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:flex">
            <div className="sm:w-44">
              <Select
                compact
                className="h-10"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
              >
                <option value="">All severities</option>
                <option value="info">Info</option>
                <option value="warning">Warning</option>
                <option value="critical">Critical</option>
              </Select>
            </div>
            <div className="sm:w-44">
              <Select
                compact
                className="h-10"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">All categories</option>
                <option value="auth">Authentication</option>
                <option value="rbac">Permissions</option>
                <option value="content">Content</option>
                <option value="publish">Publish</option>
                <option value="media">Media</option>
                <option value="lead">Leads</option>
                <option value="api">API</option>
                <option value="security">Security</option>
              </Select>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="p-10 text-center text-[14.5px] font-light text-secondary">
            Loading activity log...
          </div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-[14.5px] font-light text-secondary">
            No entries match your filters.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {items.map((log) => {
              const open = expandedId === log.id;
              const sev = SEVERITY_META[log.severity] ?? SEVERITY_META.info;
              return (
                <div key={log.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(open ? null : log.id)}
                    className="flex w-full flex-wrap items-center justify-between gap-3 px-6 py-4 text-left hover:bg-subtle/45 transition-colors cursor-pointer"
                  >
                    <div className="flex flex-wrap items-center gap-3 text-[14.5px]">
                      <span className={`h-2 w-2 shrink-0 ${sev.square}`} />
                      <span className="text-[13px] font-light text-muted tabular-nums">
                        #{log.id}
                      </span>
                      <span className="font-medium text-ink">{log.action}</span>
                      <span className="border border-border bg-canvas px-2 py-0.5 text-[12px] font-light text-secondary">
                        {log.category}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-[13.5px] font-light text-muted">
                      <span className="text-secondary">{log.actorEmail ?? "system"}</span>
                      {log.ipAddress ? <span className="tabular-nums">{log.ipAddress}</span> : null}
                      <span className="tabular-nums">{formatRelativeDate(log.timestamp)}</span>
                    </div>
                  </button>

                  {open ? (
                    <div className="grid grid-cols-1 gap-4 border-t border-border bg-canvas px-6 py-5 text-[13.5px] md:grid-cols-2">
                      <div className="space-y-2">
                        <div>
                          <div className="text-[12px] font-light text-muted">
                            Integrity hash (SHA-256)
                          </div>
                          <div className="mt-1 break-all text-[12.5px] text-ink tabular-nums">
                            {log.entryHash}
                          </div>
                        </div>
                        <div>
                          <div className="text-[12px] font-light text-muted">Previous hash</div>
                          <div className="mt-1 break-all text-[12.5px] font-light text-muted tabular-nums">
                            {log.prevHash}
                          </div>
                        </div>
                      </div>
                      <div className="space-y-3">
                        {log.beforeJson ? (
                          <div>
                            <div className="text-[12px] font-light text-muted">Before</div>
                            <pre className="mt-1 max-h-40 overflow-auto border border-border bg-surface p-3 text-[12.5px] text-secondary">
                              {log.beforeJson}
                            </pre>
                          </div>
                        ) : null}
                        {log.afterJson ? (
                          <div>
                            <div className="text-[12px] font-light text-muted">After</div>
                            <pre className="mt-1 max-h-40 overflow-auto border border-border bg-surface p-3 text-[12.5px] text-ink">
                              {log.afterJson}
                            </pre>
                          </div>
                        ) : null}
                        {log.metadataJson ? (
                          <div>
                            <div className="text-[12px] font-light text-muted">Details</div>
                            <pre className="mt-1 max-h-32 overflow-auto border border-border bg-surface p-3 text-[12.5px] text-secondary">
                              {log.metadataJson}
                            </pre>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
            {items.length < total ? (
              <div className="p-4 text-center">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={loadingMore}
                  onClick={() => void loadLogs({ offset: items.length, append: true })}
                >
                  {loadingMore ? "Loading..." : `Load more (${items.length} / ${total})`}
                </Button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
