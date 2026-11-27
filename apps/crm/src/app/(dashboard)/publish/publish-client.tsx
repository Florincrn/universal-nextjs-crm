"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowCounterClockwise, CheckCircle, CloudArrowUp } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { formatRelativeDate } from "@/lib/utils";
import type { InitialSnapshotRow } from "@/lib/dashboard-data";
import type { PendingChange } from "@/lib/cms/publish";

type SnapshotRow = InitialSnapshotRow;

export function PublishClient({
  initialCanPublish,
  initialPending,
  initialSnapshots,
}: {
  initialCanPublish: boolean;
  initialPending: PendingChange[];
  initialSnapshots: SnapshotRow[];
}) {
  const router = useRouter();
  const [canPublish, setCanPublish] = React.useState(initialCanPublish);
  const [pending, setPending] = React.useState<PendingChange[]>(initialPending);
  const [snapshots, setSnapshots] = React.useState<SnapshotRow[]>(initialSnapshots);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/admin/publish");
    if (res.ok) {
      const data = await res.json();
      setCanPublish(Boolean(data.canPublish));
      setPending(data.pending ?? []);
      setSnapshots(data.snapshots ?? []);
    }
  }, []);

  async function publishNow() {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish" }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Publish failed.");
        return;
      }
      setFeedback(`Version ${data.versionNumber} is now live on your website.`);
      await load();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function rollback(versionNumber: number) {
    if (
      !window.confirm(
        `Restore version ${versionNumber}? Your website will immediately revert to that snapshot.`,
      )
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback", versionNumber }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Rollback failed.");
        return;
      }
      setFeedback(`Website restored to version ${data.restoredFrom}.`);
      await load();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const headline =
    pending.length > 0
      ? pending.length === 1
        ? "1 change ready to publish"
        : `${pending.length} changes ready to publish`
      : "Your website is up to date";

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-border pb-7 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
            {headline}
          </h1>
          <p className="mt-2 text-[15px] font-light text-secondary">
            Review every change before going live. You can roll back to any previous version in one
            click.
          </p>
        </div>

        <Button onClick={publishNow} disabled={busy || !canPublish || pending.length === 0}>
          <CloudArrowUp size={17} weight="bold" />
          <span>
            {busy
              ? "Publishing..."
              : pending.length > 0
                ? `Publish ${pending.length} ${pending.length === 1 ? "change" : "changes"}`
                : "Everything is live"}
          </span>
        </Button>
      </div>

      {error ? (
        <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-[14px] text-rose-300">
          {error}
        </div>
      ) : null}
      {feedback ? (
        <div className="flex items-center gap-2.5 border border-emerald-500/35 bg-emerald-500/10 px-5 py-3.5 text-[14px] text-emerald-300">
          <CheckCircle size={18} weight="fill" />
          <span>{feedback}</span>
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">
          What will change on your site
        </h2>
        <div className="crm-card overflow-hidden">
          {pending.length === 0 ? (
            <div className="flex items-center gap-3 px-6 py-6 text-[15px] text-emerald-300">
              <CheckCircle size={20} weight="fill" />
              <span>No unpublished changes.</span>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {pending.map((ch) => (
                <li key={ch.key} className="p-6 space-y-3">
                  <div className="text-[14.5px] font-semibold text-ink">{ch.label}</div>
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="border border-border bg-canvas p-4">
                      <div className="text-[12.5px] font-medium text-muted">Currently live</div>
                      <div className="mt-1.5 text-[14.5px] font-light text-secondary break-words">
                        {ch.before || "(empty)"}
                      </div>
                    </div>
                    <div className="border border-emerald-500/35 bg-emerald-500/6 p-4">
                      <div className="text-[12.5px] font-medium text-emerald-300">
                        After publish
                      </div>
                      <div className="mt-1.5 text-[14.5px] font-medium text-ink break-words">
                        {ch.after || "(empty)"}
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">Version history</h2>
        <div className="crm-card overflow-hidden">
          {snapshots.length === 0 ? (
            <div className="p-6 text-[14.5px] font-light text-secondary">
              No snapshots published yet.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {snapshots.map((s, idx) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
                >
                  <div>
                    <div className="flex items-center gap-3">
                      <span className="font-heading text-[16px] font-semibold text-ink">
                        Version {s.versionNumber}
                      </span>
                      {idx === 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-emerald-400">
                          <span className="h-2 w-2 bg-emerald-400" />
                          Live now
                        </span>
                      ) : null}
                      {s.diffSummary.rollbackFrom ? (
                        <span className="text-[13px] font-light text-amber-300">
                          Restored from v{s.diffSummary.rollbackFrom}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 text-[13.5px] font-light text-muted">
                      {formatRelativeDate(s.publishedAt)}
                      {s.publishedByEmail ? ` · ${s.publishedByEmail}` : ""}
                    </div>
                  </div>

                  {idx > 0 && canPublish ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void rollback(s.versionNumber)}
                    >
                      <ArrowCounterClockwise size={15} />
                      <span>Restore v{s.versionNumber}</span>
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
