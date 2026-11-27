"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export default function TotpVerifyPage() {
  const router = useRouter();
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/totp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: code.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Incorrect code.");
        return;
      }
      router.push(data.next ?? "/");
      router.refresh();
    } catch {
      setError("Connection failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="crm-card p-7 space-y-6">
      <div>
        <h1 className="font-heading text-[22px] font-bold text-ink">Verification code</h1>
        <p className="mt-1.5 text-[14px] font-light text-secondary">
          Enter the 6-digit code from your Authenticator app or a recovery code.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="code">2FA code</Label>
          <Input
            id="code"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="123456"
            className="text-center text-[18px] font-semibold tracking-[0.2em] tabular-nums"
            required
          />
        </div>
        {error ? (
          <div className="border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-300">
            {error}
          </div>
        ) : null}
        <Button type="submit" className="w-full h-11" disabled={loading}>
          {loading ? "Verifying..." : "Open dashboard"}
        </Button>
      </form>
    </div>
  );
}
