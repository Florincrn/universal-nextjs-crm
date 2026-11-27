"use client";

import * as React from "react";
import { useParams, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

export default function AcceptInvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/invite/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: params.token, name, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not accept invite.");
        return;
      }
      router.push(data.next ?? "/totp-setup");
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
        <h1 className="font-heading text-[22px] font-bold text-ink">Activate your account</h1>
        <p className="mt-1.5 text-[14px] font-light text-secondary">
          Choose a strong password. You will set up two-factor authentication next.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="name">Full name</Label>
          <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="password">Password (min. 12 characters, uppercase, number)</Label>
          <Input
            id="password"
            type="password"
            minLength={12}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>
        {error ? (
          <div className="border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-[13.5px] text-rose-300">
            {error}
          </div>
        ) : null}
        <Button type="submit" className="w-full h-11" disabled={loading}>
          {loading ? "Activating account..." : "Activate and set up 2FA"}
        </Button>
      </form>
    </div>
  );
}
