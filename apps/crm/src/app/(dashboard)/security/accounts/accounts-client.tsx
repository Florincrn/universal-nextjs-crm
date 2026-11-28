"use client";

import * as React from "react";
import { Check, Copy, Desktop, SignOut, UserPlus } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatRelativeDate } from "@/lib/utils";

interface AccountUser {
  id: string;
  email: string;
  name: string;
  rolePreset: string;
  totpEnabled: boolean;
  isActive: boolean;
  createdAt: number;
}

interface ActiveSession {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  deviceLabel: string | null;
  ipAddress: string | null;
  mfaVerified: number;
  lastSeenAt: number;
}

export function AccountsClient() {
  const [users, setUsers] = React.useState<AccountUser[]>([]);
  const [sessions, setSessions] = React.useState<ActiveSession[]>([]);
  const [currentUserId, setCurrentUserId] = React.useState("");
  const [currentSessionId, setCurrentSessionId] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [rolePreset, setRolePreset] = React.useState("editor");
  const [inviteUrl, setInviteUrl] = React.useState<string | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    const res = await fetch("/api/admin/accounts");
    if (res.ok) {
      const data = await res.json();
      setUsers(data.users ?? []);
      setSessions(data.sessions ?? []);
      setCurrentUserId(data.currentUserId ?? "");
      setCurrentSessionId(data.currentSessionId ?? "");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function createInvite(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/accounts/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, rolePreset }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Could not create invite.");
      return;
    }
    const full = data.inviteUrl.startsWith("http")
      ? data.inviteUrl
      : `${window.location.origin}${data.inviteUrl}`;
    setInviteUrl(full);
    setEmail("");
    void load();
  }

  async function updateUser(
    userId: string,
    patch: { rolePreset?: string; isActive?: boolean; resetTotp?: boolean },
  ) {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/accounts", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...patch }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Update rejected.");
      return;
    }
    setMessage(
      patch.resetTotp
        ? "2FA cleared and active sessions revoked. User must re-enroll on next sign-in."
        : "Permissions updated.",
    );
    void load();
  }

  async function revokeSession(sessionId: string) {
    const res = await fetch("/api/admin/sessions", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    if (res.ok) {
      setMessage("Device session revoked.");
      void load();
    }
  }

  return (
    <div className="space-y-8">
      <div className="border-b border-border pb-7">
        <h1 className="font-heading text-[28px] font-bold leading-[1.15] text-ink sm:text-[34px]">
          Team & Access
        </h1>
        <p className="mt-2 text-[15px] font-light text-secondary">
          Invite teammates with single-use 72-hour links, assign role presets, and revoke active
          device sessions.
        </p>
      </div>

      {error ? (
        <div className="border border-rose-500/40 bg-rose-500/10 px-5 py-3.5 text-[14px] text-rose-300">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="border border-emerald-500/35 bg-emerald-500/10 px-5 py-3.5 text-[14px] text-emerald-300">
          {message}
        </div>
      ) : null}

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">Invite a teammate</h2>
        <div className="crm-card p-6 space-y-4">
          <form onSubmit={createInvite} className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="inv-email">Email address</Label>
              <Input
                id="inv-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="teammate@example.com"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="inv-role">Role</Label>
              <Select
                id="inv-role"
                value={rolePreset}
                onChange={(e) => setRolePreset(e.target.value)}
              >
                <option value="admin">Administrator</option>
                <option value="editor">Content Editor</option>
                <option value="analyst">Analytics Only</option>
                <option value="viewer">View Only</option>
              </Select>
            </div>
            <div className="flex items-end">
              <Button type="submit" className="w-full h-11">
                <UserPlus size={17} weight="bold" />
                <span>Create invite</span>
              </Button>
            </div>
          </form>

          {inviteUrl ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-brand-border bg-brand-soft px-4 py-3 text-[13.5px]">
              <span className="break-all text-ink">{inviteUrl}</span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  void navigator.clipboard.writeText(inviteUrl);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
              >
                {copied ? <Check size={15} /> : <Copy size={15} />}
                <span>{copied ? "Copied" : "Copy link"}</span>
              </Button>
            </div>
          ) : null}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">
          Accounts ({users.length})
        </h2>
        <div className="crm-card divide-y divide-border">
          {users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
              <div>
                <div className="text-[15.5px] font-semibold text-ink">
                  {u.name} <span className="font-light text-secondary">({u.email})</span>
                </div>
                <div className="mt-1 flex items-center gap-4 text-[13px] font-light text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 ${u.totpEnabled ? "bg-emerald-400" : "bg-amber-400"}`}
                    />
                    {u.totpEnabled ? "2FA enabled" : "2FA pending"}
                  </span>
                  <span>{u.isActive ? "Active" : "Disabled"}</span>
                </div>
              </div>

              <div className="flex w-full sm:w-auto flex-wrap items-center gap-2.5">
                <div className="w-40 flex-1 sm:flex-none">
                  <Select
                    compact
                    value={u.rolePreset}
                    onChange={(e) => void updateUser(u.id, { rolePreset: e.target.value })}
                  >
                    <option value="admin">Administrator</option>
                    <option value="editor">Editor</option>
                    <option value="analyst">Analyst</option>
                    <option value="viewer">Viewer</option>
                  </Select>
                </div>
                {u.totpEnabled && u.id !== currentUserId ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (
                        window.confirm(
                          `Reset 2FA for ${u.email}? All active sessions for this user will be signed out.`,
                        )
                      ) {
                        void updateUser(u.id, { resetTotp: true });
                      }
                    }}
                  >
                    Reset 2FA
                  </Button>
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void updateUser(u.id, { isActive: !u.isActive })}
                >
                  {u.isActive ? "Disable" : "Re-enable"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-heading text-[18px] font-semibold text-ink">
          Active devices ({sessions.length})
        </h2>
        <div className="crm-card divide-y divide-border">
          {sessions.length === 0 ? (
            <div className="p-6 text-[14.5px] font-light text-secondary">
              No active external sessions.
            </div>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-4 px-6 py-4"
              >
                <div className="flex items-start gap-3.5">
                  <Desktop size={20} className="mt-0.5 text-muted" />
                  <div>
                    <div className="text-[15px] font-medium text-ink">
                      {s.deviceLabel ?? "Device"}{" "}
                      <span className="font-light text-secondary">· {s.userEmail}</span>
                      {s.id === currentSessionId ? (
                        <span className="ml-2 text-[12.5px] font-medium text-emerald-400">
                          Current session
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-[13px] font-light text-muted tabular-nums">
                      IP {s.ipAddress ?? "n/a"} · Last seen: {formatRelativeDate(s.lastSeenAt)}
                    </div>
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => void revokeSession(s.id)}>
                  <SignOut size={15} />
                  <span>Revoke</span>
                </Button>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
