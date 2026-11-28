"use client";

import * as React from "react";
import { Check, Copy, Trash } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  revokedAt: number | null;
}

interface AlertRow {
  id: string;
  type: string;
  name: string;
  events: string[];
  enabled: boolean;
}

export function SettingsClient({
  brand,
}: {
  brand: { name: string; domain: string; accent: string };
}) {
  const [propertyId, setPropertyId] = React.useState("");
  const [measurementId, setMeasurementId] = React.useState("");
  const [serviceAccountJson, setServiceAccountJson] = React.useState("");
  const [hasServiceAccount, setHasServiceAccount] = React.useState(false);
  const [ga4Enabled, setGa4Enabled] = React.useState(false);
  const [cacheTtl, setCacheTtl] = React.useState(30);

  const [keys, setKeys] = React.useState<ApiKeyRow[]>([]);
  const [keyName, setKeyName] = React.useState("");
  const [newRawKey, setNewRawKey] = React.useState<string | null>(null);

  const [alerts, setAlerts] = React.useState<AlertRow[]>([]);
  const [alertType, setAlertType] = React.useState<"discord" | "telegram">("discord");
  const [alertName, setAlertName] = React.useState("");
  const [discordUrl, setDiscordUrl] = React.useState("");
  const [tgToken, setTgToken] = React.useState("");
  const [tgChat, setTgChat] = React.useState("");

  const [msg, setMsg] = React.useState<string | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);

  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [changingPassword, setChangingPassword] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    const [ga4Res, keysRes, alertsRes] = await Promise.all([
      fetch("/api/admin/settings/ga4"),
      fetch("/api/admin/api-keys"),
      fetch("/api/admin/alerts"),
    ]);
    if (ga4Res.ok) {
      const d = await ga4Res.json();
      setPropertyId(d.config.propertyId ?? "");
      setMeasurementId(d.config.measurementId ?? "");
      setHasServiceAccount(Boolean(d.config.hasServiceAccount));
      setGa4Enabled(Boolean(d.config.enabled));
      setCacheTtl(d.config.cacheTtlMinutes ?? 30);
    }
    if (keysRes.ok) {
      const d = await keysRes.json();
      setKeys(d.keys ?? []);
    }
    if (alertsRes.ok) {
      const d = await alertsRes.json();
      setAlerts(d.channels ?? []);
    }
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function saveGa4(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const res = await fetch("/api/admin/settings/ga4", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        propertyId,
        measurementId,
        serviceAccountJson: serviceAccountJson.trim() || undefined,
        enabled: ga4Enabled,
        cacheTtlMinutes: cacheTtl,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error ?? "Could not save GA4 settings.");
      return;
    }
    setServiceAccountJson("");
    setMsg("Google Analytics 4 configuration encrypted and saved.");
    void loadAll();
  }

  async function createApiKey(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    const res = await fetch("/api/admin/api-keys", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: keyName,
        scopes: ["snapshot:read", "ingest:write", "forms:write"],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErr(data.error ?? "Could not generate API key.");
      return;
    }
    setNewRawKey(data.rawKey);
    setKeyName("");
    void loadAll();
  }

  async function revokeApiKey(id: string) {
    setErr(null);
    const res = await fetch("/api/admin/api-keys", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setErr(data?.error ?? "Could not revoke API key.");
      return;
    }
    void loadAll();
  }

  async function createAlert(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    const config =
      alertType === "discord" ? { webhookUrl: discordUrl } : { botToken: tgToken, chatId: tgChat };
    const res = await fetch("/api/admin/alerts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: alertType,
        name: alertName,
        config,
        events: ["security.critical", "auth.lockout", "lead.created", "content.published"],
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      setErr(data?.error ?? "Could not save alert channel.");
      return;
    }
    setAlertName("");
    setDiscordUrl("");
    setTgToken("");
    setTgChat("");
    setMsg("Alert channel enabled.");
    void loadAll();
  }

  async function updatePassword(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (newPassword !== confirmPassword) {
      setErr("New passwords do not match.");
      return;
    }
    setChangingPassword(true);
    try {
      const res = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setErr(data?.error ?? "Could not update password.");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMsg("Password updated. Other active sessions have been signed out.");
    } finally {
      setChangingPassword(false);
    }
  }

  return (
    <div className="space-y-9">
      <div className="border-b border-border pb-7">
        <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
          Settings & Integrations
        </h1>
        <p className="mt-2 text-[15px] font-light text-secondary">
          Connect Google Analytics 4, instant Discord or Telegram alerts, and API keys for your
          Next.js storefront.
        </p>
      </div>

      {err ? (
        <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-[14px] text-rose-300">
          {err}
        </div>
      ) : null}
      {msg ? (
        <div className="border border-emerald-500/35 bg-emerald-500/10 px-5 py-3.5 text-[14px] text-emerald-300">
          {msg}
        </div>
      ) : null}

      <div className="crm-card grid grid-cols-1 divide-y divide-border sm:grid-cols-3 sm:divide-y-0 sm:divide-x">
        <div className="p-5">
          <div className="text-[13px] font-light text-muted">Active brand</div>
          <div className="mt-1.5 text-[16px] font-semibold text-ink">{brand.name}</div>
        </div>
        <div className="p-5">
          <div className="text-[13px] font-light text-muted">Connected domain</div>
          <div className="mt-1.5 text-[16px] font-medium text-ink">{brand.domain}</div>
        </div>
        <div className="p-5 flex items-center justify-between">
          <div>
            <div className="text-[13px] font-light text-muted">Brand accent</div>
            <div className="mt-1.5 text-[16px] font-medium text-ink">{brand.accent}</div>
          </div>
          <span
            className="h-8 w-8 border border-border"
            style={{ backgroundColor: brand.accent }}
          />
        </div>
      </div>

      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="font-heading text-[18px] font-semibold text-ink">Google Analytics 4</h2>
          <span className="inline-flex items-center gap-2 text-[13.5px] text-secondary">
            <span className={`h-2 w-2 ${ga4Enabled ? "bg-emerald-400" : "bg-muted"}`} />
            {ga4Enabled ? "Enabled" : "Disabled"}
          </span>
        </div>

        <div className="crm-card p-6">
          <form onSubmit={saveGa4} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="ga4-prop">GA4 Property ID</Label>
                <Input
                  id="ga4-prop"
                  value={propertyId}
                  onChange={(e) => setPropertyId(e.target.value)}
                  placeholder="123456789"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ga4-meas">Measurement ID</Label>
                <Input
                  id="ga4-meas"
                  value={measurementId}
                  onChange={(e) => setMeasurementId(e.target.value)}
                  placeholder="G-XXXXXXXXXX"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ga4-ttl">Cache refresh (minutes)</Label>
                <Input
                  id="ga4-ttl"
                  type="number"
                  min={5}
                  max={240}
                  value={cacheTtl}
                  onChange={(e) => setCacheTtl(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ga4-sa">
                Service Account JSON{" "}
                {hasServiceAccount ? "(encrypted at rest, leave blank to keep current)" : ""}
              </Label>
              <textarea
                id="ga4-sa"
                rows={4}
                value={serviceAccountJson}
                onChange={(e) => setServiceAccountJson(e.target.value)}
                placeholder='{"client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----..."}'
                className="w-full rounded-none border border-border bg-canvas p-3.5 text-[13.5px] text-ink placeholder:text-muted focus:border-[#1350C6] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2.5 text-[14.5px] text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={ga4Enabled}
                  onChange={(e) => setGa4Enabled(e.target.checked)}
                  className="h-4 w-4 accent-[#1350C6]"
                />
                <span>Show Google Analytics reports in Analytics</span>
              </label>
              <Button type="submit">Save GA4 settings</Button>
            </div>
          </form>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">
          Instant alerts (Discord & Telegram)
        </h2>
        <div className="crm-card p-6 space-y-5">
          <form onSubmit={createAlert} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <Select
              value={alertType}
              onChange={(e) => setAlertType(e.target.value as "discord" | "telegram")}
            >
              <option value="discord">Discord Webhook</option>
              <option value="telegram">Telegram Bot</option>
            </Select>
            <Input
              value={alertName}
              onChange={(e) => setAlertName(e.target.value)}
              placeholder="Channel name"
              required
            />
            {alertType === "discord" ? (
              <Input
                value={discordUrl}
                onChange={(e) => setDiscordUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                required
              />
            ) : (
              <div className="flex gap-2">
                <Input
                  value={tgToken}
                  onChange={(e) => setTgToken(e.target.value)}
                  placeholder="Bot Token"
                  required
                />
                <Input
                  value={tgChat}
                  onChange={(e) => setTgChat(e.target.value)}
                  placeholder="Chat ID"
                  required
                />
              </div>
            )}
            <Button type="submit" className="h-11">
              Add channel
            </Button>
          </form>

          {alerts.length > 0 ? (
            <div className="divide-y divide-border border-t border-border pt-2">
              {alerts.map((a) => (
                <div key={a.id} className="flex items-center justify-between py-3 text-[14.5px]">
                  <div className="flex items-center gap-3">
                    <span className="border border-border bg-canvas px-2 py-0.5 text-[12.5px] text-secondary capitalize">
                      {a.type}
                    </span>
                    <span className="font-medium text-ink">{a.name}</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove channel"
                    onClick={async () => {
                      setErr(null);
                      const res = await fetch("/api/admin/alerts", {
                        method: "DELETE",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ id: a.id }),
                      });
                      if (!res.ok) {
                        const data = await res.json().catch(() => null);
                        setErr(data?.error ?? "Could not delete channel.");
                        return;
                      }
                      void loadAll();
                    }}
                    className="text-muted hover:text-rose-400 cursor-pointer"
                  >
                    <Trash size={16} />
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">
          API keys for website integration
        </h2>
        <div className="crm-card p-6 space-y-5">
          <form onSubmit={createApiKey} className="flex flex-wrap gap-3">
            <Input
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key name (e.g. Production Website)"
              className="flex-1 min-w-[240px]"
              required
            />
            <Button type="submit" className="h-11">
              Generate new key
            </Button>
          </form>

          {newRawKey ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-brand-border bg-brand-soft px-4 py-3 text-[13.5px]">
              <span className="break-all text-ink">{newRawKey}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(newRawKey);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1800);
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? "Copied" : "Copy key"}</span>
              </Button>
            </div>
          ) : null}

          {keys.length > 0 ? (
            <div className="divide-y divide-border border-t border-border pt-2 text-[14.5px]">
              {keys.map((k) => (
                <div key={k.id} className="flex items-center justify-between py-3">
                  <div>
                    <span className="font-medium text-ink">{k.name}</span>{" "}
                    <span className="ml-2 text-[13px] font-light text-muted">{k.keyPrefix}•••</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span
                      className={`text-[13px] font-medium ${
                        k.revokedAt ? "text-rose-400" : "text-emerald-400"
                      }`}
                    >
                      {k.revokedAt ? "Revoked" : "Active"}
                    </span>
                    {!k.revokedAt ? (
                      <Button variant="secondary" size="sm" onClick={() => void revokeApiKey(k.id)}>
                        Revoke
                      </Button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">Account password</h2>
        <div className="crm-card p-6">
          <form onSubmit={updatePassword} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="cur-pw">Current password</Label>
                <Input
                  id="cur-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">New password (12+ chars, A-Z, 0-9)</Label>
                <Input
                  id="new-pw"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cnf-pw">Confirm new password</Label>
                <Input
                  id="cnf-pw"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <p className="text-[13px] font-light text-muted">
                Changing your password signs out all other active devices automatically.
              </p>
              <Button type="submit" disabled={changingPassword}>
                {changingPassword ? "Updating..." : "Update password"}
              </Button>
            </div>
          </form>
        </div>
      </section>
    </div>
  );
}
