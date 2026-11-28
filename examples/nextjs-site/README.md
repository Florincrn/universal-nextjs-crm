# Example Next.js Client Website

A minimal Next.js App Router storefront demonstrating end-to-end integration with **Universal Next.js Client CRM & CMS** via `@crnweb/sdk`:

1. **On-Demand ISR Content (`src/app/page.tsx`)** — Reads published copy and collections via `getCmsSnapshot` + `readCmsText` (`@crnweb/sdk/next`).
2. **Signed Revalidation Webhook (`src/app/api/revalidate/route.ts`)** — Verifies `X-CRN-Signature` with `verifyRevalidateSignature` and runs `revalidateTag("cms-snapshot")`.
3. **Cookieless Tracker (`src/components/crn-tracker-boot.tsx`)** — Initializes `<3 KB` `initCrnTracker` (`@crnweb/sdk/tracker`) so `[data-track="..."]` buttons and `[data-track-form="..."]` forms feed directly into Analytics & Funnels.
4. **Leads Inbox Form (`src/components/quote-form.tsx`)** — Submits directly to `POST /api/v1/forms/quote` via `submitCrnForm` with honeypot spam protection and zero duplicate analytics events.

## Quick Start

1. Make sure the CRM is running locally on `http://localhost:3000` (with `CLIENT_SITE_ORIGIN=http://localhost:3001`, `CLIENT_REVALIDATE_URL=http://localhost:3001/api/revalidate`, and `CLIENT_REVALIDATE_SECRET=dev-revalidate-secret` in `apps/crm/.env.local`).
2. Build the SDK once from the monorepo root:
   ```bash
   npm --workspace=packages/sdk run build
   ```
3. Install and run this example on port `3001`:
   ```bash
   cd examples/nextjs-site
   cp .env.example .env.local
   npm install
   npm run dev
   ```
4. Open `http://localhost:3001`, click the CTA, submit the quote form, then edit copy in the CRM (`http://localhost:3000/content/pages`) and click **Publish** to watch the storefront update via On-Demand ISR.
