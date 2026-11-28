# Universal Next.js Client CRM & CMS

[![CI](https://github.com/Florincrn/universal-nextjs-crm/actions/workflows/ci.yml/badge.svg)](https://github.com/Florincrn/universal-nextjs-crm/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-1350C6.svg)](./LICENSE)
![Next.js 15](https://img.shields.io/badge/Next.js-15-0D1012)
![SQLite WAL](https://img.shields.io/badge/SQLite-WAL-0D1012)

A self-hosted, single-tenant **CRM, schema-driven CMS, cookieless analytics engine, conversion funnel tracker, and tamper-evident audit system** built specifically for agencies and developers shipping **Next.js App Router** websites.

Clone the repository once per client, edit a single typed schema file (`cms.config.ts`), and deploy an isolated **120–200 MB RAM** container with zero external database dependencies and zero monthly per-seat SaaS fees.

---

## Interface Preview

| Overview & Live Traffic | Conversion Funnels |
| --- | --- |
| ![Overview Dashboard](./docs/screenshots/overview.png) | ![Conversion Funnels](./docs/screenshots/funnels.png) |

| Leads Inbox & Customer Journey | Safe Side-by-Side Publish Diff |
| --- | --- |
| ![Leads & Inbox](./docs/screenshots/leads.png) | ![Publish Diff & Version History](./docs/screenshots/publish.png) |

---

## Why This Tool Exists

Most client websites end up bolted onto either an over-engineered enterprise CRM, a multi-tenant headless CMS with steep monthly bills, or a fragile WordPress admin panel that non-technical business owners are afraid to touch.

**Universal Next.js Client CRM** solves that gap with four core principles:

1. **Physical Single-Tenant Isolation:** Every client runs their own SQLite WAL database and disk media store inside an isolated Docker container. One client's data can never leak into another's, and migrating or backing up a client is literally one encrypted file.
2. **Built for Non-Technical Business Owners:** Plain language, high-contrast dark UI (`#0D1012` / `#1350C6` / `#F4F5F6`), sharp architectural layout, and zero developer jargon on client screens. Business owners check leads, inspect pre-configured funnels, and edit copy safely without breaking layouts.
3. **Zero-Cookie First-Party Analytics + Optional GA4:** Capture pageviews, CTA clicks, form starts/submissions, and multi-step conversion funnels without cookies or third-party scripts (`<3 KB` `sendBeacon` tracker). Optionally connect **Google Analytics 4 Data API v1** and **Consent Mode v2** when clients run Google Ads.
4. **Hardened Security by Default:** Mandatory TOTP 2FA, scrypt password hashing with timing-oracle protection, strict CSRF/CORS/SSRF guards, magic-byte media sanitization, RBAC, and an append-only **SHA-256 hash-chained Security Log**.

---

## Complete Feature Overview

### 1. Schema-Driven Headless CMS (`cms.config.ts`)
- **Single source of truth:** Define pages, editable field types (`text`, `textarea`, `richtext`, `image`, `link`, `boolean`, `number`, `select`), drag-and-drop sortable collections, and public forms in TypeScript (`@crnweb/sdk/schema`).
- **Safe Draft → Diff → Publish workflow:** Edits save only changed fields to drafts; the live website never changes until an authorized user reviews the side-by-side diff and clicks **Publish**.
- **Atomic On-Demand ISR & 1-Click Rollback:** Publishing creates an immutable versioned snapshot (`v1`, `v2`, ...) and triggers an HMAC-SHA256 signed webhook (`X-CRN-Signature`) to Next.js `revalidateTag("cms-snapshot")`. Roll back to any previous version in one click.
- **Media Library with Reference Protection:** Validates uploads via magic bytes (PNG, JPG, WebP, GIF, PDF — rejects SVG/HTML), strips EXIF/GPS metadata and converts images to optimized WebP with `sharp`, serves assets with `Content-Security-Policy: default-src 'none'; sandbox`, and blocks deletion of assets currently used on the site.

### 2. Hybrid Analytics & Conversion Funnels
- **Cookieless First-Party Tracker (`@crnweb/sdk/tracker`):** Tracks pageviews, `[data-track="..."]` clicks, and `[data-track-form="..."]` form starts/submits directly on Server Component HTML (zero `onClick` boilerplate). Uses `text/plain` `sendBeacon` (zero CORS preflight failures on unload) and daily-rotating HMAC session hashes (plaintext IPs are never stored in analytics).
- **Multi-Step Conversion Funnels:** Strict chronological funnel evaluation per session within configurable time windows, automatic biggest drop-off detection, median time between steps, and UTM/device breakdowns. Read-first UI for clients; configuration tucked in an admin-only slide-over drawer.
- **Optional Google Analytics 4 + Consent Mode v2:** Lazy-loaded GA4 tab (never blocks local SQLite analytics) with encrypted Service Account credentials, SQLite response caching, and built-in `window.crnConsent` helper.
- **Zero-Dependency Native SVG Charts:** Crisp dark area charts with hover crosshairs, tooltips, and HTML axes — keeping First Load JS at `118–125 kB`.

### 3. Leads Inbox & Customer Journey (GDPR-Ready)
- **Public Form Intake API (`POST /api/v1/forms/[slug]`):** Schema-whitelisted fields, hidden `_hp` honeypot spam trap, strict CORS & rate limiting, and automatic attribution into funnel analytics.
- **Customer Journey Timeline:** Automatically links each lead to its anonymous browsing session so sales teams see every page visited and CTA clicked before the form was submitted.
- **Pipeline, CSV Export & GDPR Erasure:** 1-click status updates (`Unread`, `Contacted`, `Qualified`, `Won`, `Closed`), internal notes, formula-injection-safe CSV export, and audited GDPR deletion.

### 4. Security, RBAC & Tamper-Evident Audit Trail
- **Mandatory 2FA (TOTP) & Account Lockout:** OWASP `scrypt` hashing (`N=32768`), timing-safe dummy verify on unknown emails, QR enrollment with 8 single-use atomic recovery codes, 90-second TOTP anti-replay guard, session rotation on MFA elevation, and 15-minute lockout after 5 failed attempts.
- **Role-Based Access Control (RBAC):** `Administrator`, `Editor`, `Analyst`, and `Viewer` presets with per-section read/write enforcement, single-use 72-hour invite links, active session revocation, admin 2FA reset (forces fresh TOTP enrollment + revokes active sessions), self-service password rotation, and self-lockout protection (cannot disable the last user manager).
- **Tamper-Evident Security Logs:** Append-only SQLite audit trail linked via `SHA-256(prev_hash | canonical_payload)`, automatic secret redaction (`[REDACTED]`), `O(1)` RAM streaming chain integrity verifier, debounced search, pagination, and safe CSV/JSON export.
- **Instant Alerts & Encrypted Backups:** Encrypted Discord Webhook, Telegram Bot, and Resend email alerts with strict SSRF allowlists, plus a zero-dependency **AES-256-GCM backup & restore CLI** (`deploy/encrypted-backup.mjs`).

---

## Architecture

```mermaid
flowchart LR
  Visitor["Website Visitor"] -->|HTTPS| Site["Client Next.js Site"]
  Site -->|"GET /api/v1/snapshot (ISR)"| CRM["Universal CRM (Next.js Standalone)"]
  Site -->|"sendBeacon -> /api/ingest"| CRM
  Site -->|"POST /api/v1/forms/:slug"| CRM
  CRM -->|"POST /api/revalidate (HMAC)"| Site
  Admin["Client / Admin"] -->|"HTTPS + Cookie + 2FA"| Caddy["Caddy TLS Proxy"]
  Caddy -->|"X-Real-IP"| CRM
  CRM --> DB[("SQLite WAL + Media Disk")]
  CRM -->|"Optional Lazy RPC"| GA4["GA4 Data API v1"]
  CRM -->|"SSRF-Guarded Webhooks"| Alerts["Discord / Telegram / Resend"]
```

For full technical documentation covering every flow, API route, security control, and go-live checklist, see **[DOCS.md](./DOCS.md)**.

---

## Quick Start (Local Development)

### Prerequisites
- **Node.js 22+** and **npm 10+**

### 1. Install & Configure
```bash
git clone https://github.com/Florincrn/universal-nextjs-crm.git
cd universal-nextjs-crm
npm install
cp .env.example apps/crm/.env.local
```

Generate strong 32-byte hex secrets for `CRM_ENCRYPTION_KEY` and `CRM_SESSION_SECRET`:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### 2. Customize Your Client Schema
Edit [`apps/crm/cms.config.ts`](./apps/crm/cms.config.ts) to define your brand, pages, collections, and forms.

### 3. Run Locally (with Optional Synthetic Demo Data)
```bash
# Optional: populate 14 days of synthetic traffic, 2 funnels, 5 demo leads, and sample collections
npm run seed:demo

# Start development server at http://localhost:3000
npm run dev
```

- **Fresh start (no demo seed):** Open `http://localhost:3000/setup` to create the first admin account and enroll 2FA.
- **Demo preview:** Add `CRM_DEV_AUTO_LOGIN=true` to `apps/crm/.env.local` (strictly ignored when `NODE_ENV=production`) to jump straight into the seeded dashboard.

---

## Integrating With a Next.js Client Website (`@crnweb/sdk`)

The workspace ships `@crnweb/sdk` with clean subpath exports so server-only Node modules (`node:crypto`) never enter browser bundles. For a complete runnable starter wired end-to-end (ISR snapshot, signed `/api/revalidate`, `<CrnTracker>`, and quote form), see **[`examples/nextjs-site/`](./examples/nextjs-site)**.

### 1. Read Published Content with On-Demand ISR
```ts
import { getCmsSnapshot, readCmsText } from "@crnweb/sdk/next";

export default async function HomePage() {
  const cms = await getCmsSnapshot({
    crmUrl: process.env.CRM_URL!,
    apiKey: process.env.CRM_API_KEY,
  });

  return <h1>{readCmsText(cms, "home.heroHeadline", "Welcome")}</h1>;
}
```

### 2. Revalidate Webhook (`/api/revalidate/route.ts`)
```ts
import { revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { verifyRevalidateSignature } from "@crnweb/sdk/next";

export async function POST(req: Request) {
  const raw = await req.text();
  const valid = verifyRevalidateSignature(
    raw,
    req.headers.get("x-crn-signature"),
    process.env.CRM_REVALIDATE_SECRET!,
  );
  if (!valid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  revalidateTag("cms-snapshot");
  return NextResponse.json({ revalidated: true });
}
```

### 3. Cookieless Tracker + Form Submission
```tsx
"use client";
import { useEffect } from "react";
import { initCrnTracker, submitCrnForm } from "@crnweb/sdk/tracker";

export function AnalyticsBridge() {
  useEffect(() => {
    const tracker = initCrnTracker({
      crmUrl: process.env.NEXT_PUBLIC_CRM_URL!,
      ga4MeasurementId: process.env.NEXT_PUBLIC_GA4_ID, // optional
    });
    return () => tracker.destroy();
  }, []);

  return null;
}

// Track clicks & forms directly on Server Component HTML:
// <button data-track="cta_request_quote">Request a quote</button>
// <form data-track-form="quote" onSubmit={() => submitCrnForm(...)}>...</form>
```

---

## Production Deployment & Encrypted Backups

### Docker Compose + Caddy
```bash
docker compose -f deploy/docker-compose.yml up -d --build
```
- Multi-stage Alpine container running as non-root `nextjs` user (`384 MB` memory limit, `TRUST_PROXY=true`).
- Sample reverse proxy with automatic HTTPS TLS 1.3 in [`deploy/Caddyfile`](./deploy/Caddyfile).

### AES-256-GCM Backup & Restore
```bash
export CRM_BACKUP_KEY="<64-hex-chars>"
node deploy/encrypted-backup.mjs backup apps/crm/data backups/client-backup.enc
node deploy/encrypted-backup.mjs restore backups/client-backup.enc restore-dir
```

---

## Verification Scripts

```bash
npm run format:check  # Prettier formatting check
npm run typecheck     # TypeScript strict check across SDK & CRM
npm run test          # 23 unit & API integration tests (SDK, Security, CMS, Funnels, Routes, Backup)
npm run build         # Production standalone Next.js build
```

## Security & License

- Security disclosures: see **[SECURITY.md](./SECURITY.md)**.
- License: **[MIT](./LICENSE)** © 2026 Florincrn.
