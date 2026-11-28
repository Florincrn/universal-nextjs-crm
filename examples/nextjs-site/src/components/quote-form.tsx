"use client";

import * as React from "react";
import { submitCrnForm } from "@crnweb/sdk/tracker";

const fieldStyle: React.CSSProperties = {
  width: "100%",
  padding: "10px 12px",
  border: "1px solid #242A30",
  backgroundColor: "#13171B",
  color: "#F4F5F6",
  fontSize: 15,
  boxSizing: "border-box",
};

export function QuoteForm() {
  const [status, setStatus] = React.useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const crmUrl = process.env.NEXT_PUBLIC_CRM_URL;
    if (!crmUrl) {
      setError("NEXT_PUBLIC_CRM_URL is not configured.");
      setStatus("error");
      return;
    }

    setStatus("sending");
    setError(null);
    const fd = new FormData(e.currentTarget);

    try {
      const res = await submitCrnForm({
        crmUrl,
        formSlug: "quote",
        fields: {
          name: String(fd.get("name") ?? ""),
          email: String(fd.get("email") ?? ""),
          company: String(fd.get("company") ?? ""),
          budget: String(fd.get("budget") ?? ""),
          details: String(fd.get("details") ?? ""),
          _hp: String(fd.get("_hp") ?? ""),
        },
      });
      if (!res.ok) {
        setError(res.error ?? "Submission failed.");
        setStatus("error");
        return;
      }
      e.currentTarget.reset();
      setStatus("sent");
    } catch {
      setError("Could not reach the CRM server.");
      setStatus("error");
    }
  }

  return (
    <form
      data-track-form="quote"
      onSubmit={onSubmit}
      style={{ display: "grid", gap: 14, maxWidth: 520 }}
    >
      {/* Hidden honeypot field: bots fill this, humans leave it blank */}
      <input
        type="text"
        name="_hp"
        tabIndex={-1}
        autoComplete="off"
        style={{ display: "none" }}
      />
      <input name="name" placeholder="Your name" required style={fieldStyle} />
      <input name="email" type="email" placeholder="Work email" required style={fieldStyle} />
      <input name="company" placeholder="Company" style={fieldStyle} />
      <input name="budget" placeholder="Estimated budget (e.g. $5,000+)" style={fieldStyle} />
      <textarea
        name="details"
        rows={4}
        placeholder="Tell us about your project"
        required
        style={fieldStyle}
      />

      {status === "sent" ? (
        <div style={{ color: "#34D399", fontSize: 14 }}>
          Thank you! Your inquiry is now in the CRM Leads Inbox.
        </div>
      ) : null}
      {status === "error" && error ? (
        <div style={{ color: "#FB7185", fontSize: 14 }}>{error}</div>
      ) : null}

      <button
        type="submit"
        disabled={status === "sending"}
        style={{
          backgroundColor: "#1350C6",
          color: "#FFFFFF",
          border: "none",
          padding: "12px 20px",
          fontWeight: 600,
          cursor: "pointer",
          justifySelf: "start",
        }}
      >
        {status === "sending" ? "Sending..." : "Send inquiry"}
      </button>
    </form>
  );
}
