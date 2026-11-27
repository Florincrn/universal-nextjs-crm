"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Check, Copy } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Input, Label, Skeleton } from "@/components/ui/input";

export default function TotpSetupPage() {
  const router = useRouter();
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null);
  const [secret, setSecret] = React.useState<string | null>(null);
  const [code, setCode] = React.useState("");
  const [recoveryCodes, setRecoveryCodes] = React.useState<string[] | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/auth/totp/setup")
      .then(async (res) => {
        if (res.status === 401) {
          router.replace("/login");
          return;
        }
        const data = await res.json();
        if (!res.ok) {
          setError(data.error ?? "Could not generate 2FA key.");
          return;
        }
        setQrDataUrl(data.qrDataUrl);
        setSecret(data.secret);
      })
      .catch(() => setError("Failed to load 2FA setup."));
  }, [router]);

  async function onVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/totp/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.replace(/\s+/g, "") }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Invalid code.");
        return;
      }
      setRecoveryCodes(data.recoveryCodes ?? []);
    } catch {
      setError("Connection failed.");
    } finally {
      setLoading(false);
    }
  }

  function copyRecovery() {
    if (!recoveryCodes) return;
    void navigator.clipboard.writeText(recoveryCodes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (recoveryCodes) {
    return (
      <div className="crm-card p-7 space-y-5">
        <div>
          <h1 className="font-heading text-[21px] font-bold text-ink">Save your recovery codes</h1>
          <p className="mt-1.5 text-[14px] font-light text-secondary">
            Each code works once if you lose your phone. They will not be shown again.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 border border-border bg-canvas p-4 text-[13.5px] font-medium text-ink tabular-nums">
          {recoveryCodes.map((c) => (
            <div key={c} className="border border-border bg-surface px-3 py-2 text-center">
              {c}
            </div>
          ))}
        </div>
        <div className="flex gap-2.5">
          <Button type="button" variant="secondary" className="flex-1" onClick={copyRecovery}>
            {copied ? <Check size={16} /> : <Copy size={16} />}
            <span>{copied ? "Copied" : "Copy codes"}</span>
          </Button>
          <Button
            type="button"
            className="flex-1"
            onClick={() => {
              router.push("/");
              router.refresh();
            }}
          >
            Open dashboard
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="crm-card p-7 space-y-5">
      <div>
        <h1 className="font-heading text-[21px] font-bold text-ink">
          Enable two-factor authentication
        </h1>
        <p className="mt-1.5 text-[14px] font-light text-secondary">
          Scan the QR code with Google Authenticator, Microsoft Authenticator, or 1Password.
        </p>
      </div>

      <div className="flex flex-col items-center border border-border bg-canvas p-5">
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qrDataUrl} alt="2FA QR Code" className="h-44 w-44 bg-white p-2" />
        ) : (
          <Skeleton className="h-44 w-44" />
        )}
        {secret ? (
          <div className="mt-3 text-center">
            <div className="text-[12px] font-light text-muted">Manual key</div>
            <div className="mt-1 break-all text-[13px] font-medium text-ink tabular-nums">
              {secret}
            </div>
          </div>
        ) : null}
      </div>

      <form onSubmit={onVerify} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="code">6-digit code</Label>
          <Input
            id="code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            className="text-center text-[18px] font-semibold tracking-[0.25em] tabular-nums"
            required
          />
        </div>
        {error ? (
          <div className="border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-300">
            {error}
          </div>
        ) : null}
        <Button type="submit" className="w-full h-11" disabled={loading || !secret}>
          {loading ? "Verifying..." : "Confirm and enable 2FA"}
        </Button>
      </form>
    </div>
  );
}
