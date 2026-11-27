# Complete Technical Documentation — Universal Next.js Client CRM

End-to-end engineering and operations guide for **Universal Next.js Client CRM**: architecture, client onboarding, authentication/2FA/RBAC, CMS Draft/Publish/ISR/Rollback, hybrid cookieless + GA4 analytics, conversion funnels, leads inbox with customer journey, SHA-256 audit logs, and production deployment.

---

## 1. Architecture & Single-Tenant Isolation

Every client receives a **physically isolated instance** (dedicated Docker container + dedicated SQLite WAL file + dedicated disk media directory). No database is shared across clients.

```mermaid
flowchart LR
  Visitor["Website Visitor"] -->|HTTPS| Site["Client Next.js Site"]
  Site -->|"GET /api/v1/snapshot (ISR tag: cms-snapshot)"| CRM["Universal CRM (Next.js Standalone)"]
  Site -->|"sendBeacon text/plain -> /api/ingest"| CRM
  Site -->|"POST /api/v1/forms/:slug"| CRM
  CRM -->|"POST /api/revalidate (HMAC SHA-256)"| Site
  Admin["Admin / Editor"] -->|"HTTPS + Cookie + TOTP 2FA"| Caddy["Caddy Reverse Proxy (TLS 1.3)"]
  Caddy -->|"X-Real-IP + TRUST_PROXY=true"| CRM
  CRM --> DB[("SQLite WAL + Media Disk")]
  CRM -->|"Lazy RPC (8s timeout)"| GA4["Google Analytics 4 API"]
  CRM -->|"SSRF Allowlist"| Alerts["Discord / Telegram / Resend"]
```

### Monorepo Layout

- `packages/sdk` (`@crnweb/sdk`) — Client website SDK with clean subpath exports:
  - `@crnweb/sdk/schema` — `defineCms`, `definePage`, `defineCollection`, `defineForm`, `field.*`, `extractPageFieldEntries`
  - `@crnweb/sdk/next` — `getCmsSnapshot` (ISR `revalidateTag` + `8s` timeout), `verifyRevalidateSignature`, `readCmsText`
  - `@crnweb/sdk/tracker` — `initCrnTracker` (`text/plain` `sendBeacon`, GA4 Consent Mode v2), `submitCrnForm` (automatic `form_submit` deduplication)
- `apps/crm` (`@crnweb/crm`) — Next.js 15 App Router (`output: "standalone"`), SQLite WAL (`better-sqlite3`), dark-mode sharp UI (`0px`), `Outfit` + `Lexend Deca` typography, native zero-dependency SVG charts.
- `deploy/` — Non-root multi-stage `Dockerfile`, `docker-compose.yml` (`384M` RAM cap), `Caddyfile` (auto TLS + `X-Real-IP`), `encrypted-backup.mjs` (AES-256-GCM).

---

## 2. Client Onboarding Workflow (5 Steps)

1. **Edit `apps/crm/cms.config.ts`:** Configure `brand` (name, domain, accent color, optional `logoUrl`), `pages`, `collections`, and `forms`. On startup, default page fields are synced into `content_fields` as published (`0` false pending drafts).
2. **Configure `apps/crm/.env.local` (from `.env.example`):**
   - `CRM_ENCRYPTION_KEY`: 64 hex chars (32 bytes) for AES-256-GCM encryption at rest.
   - `CRM_SESSION_SECRET`: 32+ random bytes for daily-rotating cookieless session HMACs.
   - `TRUST_PROXY=true` in production behind Caddy/Cloudflare (`false` when exposed directly).
   - `CLIENT_SITE_ORIGIN`: exact allowed origin(s) for public CORS (`https://example.com`).
   - `CLIENT_REVALIDATE_URL` & `CLIENT_REVALIDATE_SECRET`: Next.js revalidate endpoint + HMAC secret.
   - `ANALYTICS_RETENTION_DAYS`: automatic retention window for `analytics_events` (default `365`).
3. **Launch:** Run locally (`npm install && npm run dev`) or deploy via `docker compose -f deploy/docker-compose.yml up -d --build`.
4. **Bootstrap the First Admin:** Open `/setup` (atomic single-use transaction), set a strong password (12+ chars, uppercase, digit), enroll TOTP 2FA at `/totp-setup`, and store the 8 recovery codes offline.
5. **Connect the Next.js Site:** Generate an API key in `/settings` (displayed once, stored only as SHA-256 hash), configure env vars on the storefront, and mount `initCrnTracker` from `@crnweb/sdk/tracker`.

---

## 3. Authentication, Mandatory 2FA & RBAC

```mermaid
sequenceDiagram
  participant U as User
  participant CRM as CRM Auth API
  participant DB as SQLite
  U->>CRM: POST /api/auth/login (email + password)
  CRM->>CRM: Strict Same-Origin CSRF + Rate Limit (12 / 5min)
  CRM->>DB: Lookup user (+ dummy scrypt if missing)
  CRM->>CRM: Verify scrypt (N=32768) + lockout check
  CRM->>DB: Create session (mfa_verified=0)
  CRM-->>U: HttpOnly Cookie (__Host-crnweb_session) -> /totp-verify
  U->>CRM: POST /api/auth/totp/verify (6-digit TOTP or recovery code)
  CRM->>CRM: Verify TOTP + 90s anti-replay (or atomic recovery UPDATE)
  CRM->>DB: Revoke pre-MFA session + Create elevated session (mfa_verified=1)
  CRM-->>U: Rotated Cookie -> /
```

### Security Controls

- **Password Hashing:** Native Node `scrypt` (`N=32768, r=8, p=1`) with `timingSafeEqual` and dummy verification on unknown/inactive accounts to eliminate email-enumeration timing oracles.
- **Mandatory TOTP 2FA:** Secrets encrypted with AES-256-GCM at rest, 90-second anti-replay guard (`consumeTotpCodeOnce`), atomic single-use recovery codes (`UPDATE ... WHERE used_at IS NULL`), rate limiting on both enrollment and verification, and `Cache-Control: no-store`.
- **Sessions:** 32-byte random token stored as SHA-256 hash, `HttpOnly`, `SameSite=Lax`, `Secure` + `__Host-` prefix in production, 12-hour TTL, rotated on MFA elevation, throttled `last_seen_at` writes (max once per 60s), automatic pruning of expired/revoked sessions (>7 days).
- **Rate Limiting & Lockout:** 5 failed passwords trigger a 15-minute lockout; in-memory buckets capped at 10,000 entries with eviction; proxy IP headers trusted only when `TRUST_PROXY=true`; `Retry-After` returned on all `429` responses.
- **Strict CSRF:** Mutating cookie-authenticated requests reject `cross-site`, `same-site` (subdomain), and requests missing `Origin`, `Referer`, and `Sec-Fetch-Site: same-origin`.
- **RBAC:** `admin`, `editor`, `analyst`, and `viewer` presets, atomic single-use 72-hour invites, active session revocation, and self-lockout prevention (cannot disable/demote the last active user manager).

---

## 4. CMS Flow: Draft → Diff → Atomic Publish → ISR → Rollback

1. **Pages & Copy (`/content/pages`):** Server-rendered initial data; `PATCH /api/admin/content/pages` sends only modified fields and validates keys against `cms.config.ts`.
2. **Collections (`/content/collections/[slug]`):** Schema-validated CRUD with `draft`/`published`/`archived` statuses and `@dnd-kit` drag-and-drop sorting.
3. **Media Library (`/media`):** Validates uploads via magic bytes (PNG, JPG, WebP, GIF, PDF), re-encodes static images via `sharp` to WebP (max `2400px`, EXIF/GPS stripped), serves via `/api/v1/media/[id]` with `Content-Security-Policy: default-src 'none'; sandbox` and `Content-Disposition: attachment` for PDFs, and prevents deleting files referenced by pages or collections (resolved in 2 batch queries).
4. **Atomic Publish & Rollback (`/publish`):** Copies `draft → published` inside an `immediate()` SQLite transaction, writes an immutable versioned snapshot to `publish_snapshots`, triggers the SSRF-guarded HMAC webhook to `CLIENT_REVALIDATE_URL`, and supports 1-click rollback to any prior version.

---

## 5. Hybrid Analytics & Conversion Funnels

- **Cookieless First-Party Collection:** `@crnweb/sdk/tracker` batches events via `sendBeacon` (`text/plain;charset=UTF-8`, avoiding CORS preflight blocks on unload). `POST /api/ingest` validates CORS origin, caps payload size at `64 KB`, computes daily-rotating `HMAC-SHA256` anonymous session IDs (never stores plaintext IPs), and periodically prunes events older than `ANALYTICS_RETENTION_DAYS`.
- **Optional GA4 Data API v1:** Configured in `/settings` (encrypted Service Account JSON). Local analytics render immediately via SSR; GA4 data loads lazily only on the GA4 tab with SQLite TTL caching, `8s` RPC timeouts, and clean client teardown (`client.close()`).
- **Funnel Engine (`/funnels`):** Queries `analytics_events` using `event_type IN (...)` backed by composite index `idx_events_created_type(created_at, event_type)`, evaluates chronological step progression within `windowHours`, highlights the largest drop-off step, computes median time between steps, and breaks down conversion by UTM source and device.

---

## 6. Leads Inbox & Customer Journey (`/leads`)

- `POST /api/v1/forms/[slug]` enforces CORS, rate limits (`10 / 10min`), `32 KB` body cap, `_hp` honeypot spam trap, and strict field whitelisting from `cms.config.ts`.
- Atomically inserts both the `leads` record and a `form_submit` analytics event for funnel attribution, and links the lead to its session's pre-conversion Customer Journey.
- Exports CSV sanitized against spreadsheet formula injection (`=`, `+`, `-`, `@`) and provides audited GDPR permanent deletion.

---

## 7. Tamper-Evident Security Logs & Alerts

- Every critical action is appended to `security_logs` in an `immediate()` transaction with `entry_hash = SHA256(prev_hash | canonical_payload)` and automatic secret redaction.
- **Integrity Verification (`/security/logs`):** Streams rows with `better-sqlite3` `.iterate()` in `O(1)` memory so verification stays safe inside a `384 MB` container even with 100k+ entries.
- **Alerts:** Encrypted Discord Webhook, Telegram Bot, and Resend email channels validated against strict SSRF allowlists (`url-guard.ts`) on both configuration and delivery.

---

## 8. Route Map

### UI Pages
- **Auth:** `/setup`, `/login`, `/totp-setup`, `/totp-verify`, `/invite/[token]`
- **Dashboard:** `/` (SSR), `/funnels` (SSR), `/analytics` (SSR), `/leads` (SSR), `/content/pages` (SSR), `/content/collections/[slug]`, `/media`, `/publish` (SSR), `/security/logs`, `/security/accounts`, `/settings`

### API Endpoints
- **Auth:** `POST /api/auth/{setup,login,logout,invite/accept}`, `GET|POST /api/auth/totp/setup`, `POST /api/auth/totp/verify`
- **Admin (CSRF + Session + MFA + RBAC):** `/api/admin/{accounts,accounts/invite,sessions,alerts,analytics,api-keys,content/pages,content/collections/[slug],funnels,leads,media,publish,security-logs,security-logs/export,security-logs/verify,settings/ga4}`
- **Public / Storefront:** `GET /api/health`, `GET /api/v1/snapshot`, `GET /api/v1/media/[id]`, `POST /api/v1/forms/[slug]`, `POST /api/ingest`

---

## 9. Production Go-Live Checklist

- [ ] Set `NODE_ENV=production` and `TRUST_PROXY=true` behind Caddy/Cloudflare; ensure `CRM_DEV_AUTO_LOGIN` is **unset**.
- [ ] Generate unique 64-hex `CRM_ENCRYPTION_KEY` and `CRM_SESSION_SECRET` and store copies offline.
- [ ] Set exact `CLIENT_SITE_ORIGIN` and `https://` `CLIENT_REVALIDATE_URL` + `CLIENT_REVALIDATE_SECRET`.
- [ ] Bootstrap the initial admin via `/setup`, enroll 2FA, and save the 8 recovery codes securely.
- [ ] Generate a production API key in `/settings` (automatically locks `/api/v1/snapshot` behind Bearer auth).
- [ ] Configure at least one alert channel (Discord or Telegram) and schedule daily `deploy/encrypted-backup.mjs backup`.
