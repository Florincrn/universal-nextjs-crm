import crypto from "node:crypto";

export interface SnapshotResponse {
  version: number;
  publishedAt: number;
  brand: {
    name: string;
    domain: string;
    accent: string;
  };
  pages: Record<string, Record<string, string>>;
  collections: Record<
    string,
    Array<{ id: string; slug: string; sortOrder: number; data: Record<string, unknown> }>
  >;
}

/**
 * Fetches the latest published CMS snapshot from a CRNWeb CRM instance.
 * Designed for Next.js App Router Server Components with On-Demand ISR (`tags: ['cms-snapshot']`).
 */
export async function getCmsSnapshot(opts: {
  crmUrl: string;
  apiKey?: string;
  revalidateSeconds?: number | false;
}): Promise<SnapshotResponse> {
  const url = `${opts.crmUrl.replace(/\/$/, "")}/api/v1/snapshot`;
  const res = await fetch(url, {
    headers: opts.apiKey ? { Authorization: `Bearer ${opts.apiKey}` } : undefined,
    signal: AbortSignal.timeout(8000),
    next: {
      tags: ["cms-snapshot"],
      ...(opts.revalidateSeconds !== undefined ? { revalidate: opts.revalidateSeconds } : {}),
    },
  } as RequestInit);

  if (!res.ok) {
    throw new Error(`CRNWeb snapshot fetch failed: HTTP ${res.status}`);
  }
  return (await res.json()) as SnapshotResponse;
}

/**
 * Verifies the HMAC-SHA256 `X-CRN-Signature` header sent by CRNWeb CRM
 * to your Next.js `/api/revalidate` route handler.
 */
export function verifyRevalidateSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
): boolean {
  if (!signatureHeader || !secret) return false;
  const provided = signatureHeader.replace(/^sha256=/, "").trim();
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Helper to read a page field with safe fallback.
 */
export function readCmsText(
  snapshot: SnapshotResponse | null | undefined,
  key: `${string}.${string}`,
  fallback: string,
): string {
  if (!snapshot) return fallback;
  const dot = key.indexOf(".");
  if (dot === -1) return fallback;
  const page = key.slice(0, dot);
  const field = key.slice(dot + 1);
  return snapshot.pages?.[page]?.[field] ?? fallback;
}
