import { writeSecurityLog } from "./audit";

interface Bucket {
  timestamps: number[];
}

const MAX_BUCKETS = 10_000;
const buckets = new Map<string, Bucket>();
let lastPrune = Date.now();

function prune(now: number, maxWindowMs: number): void {
  if (now - lastPrune < 60_000 && buckets.size < MAX_BUCKETS) return;
  lastPrune = now;
  for (const [key, bucket] of buckets.entries()) {
    bucket.timestamps = bucket.timestamps.filter((t) => now - t < maxWindowMs);
    if (bucket.timestamps.length === 0) buckets.delete(key);
  }
  // Evict oldest keys if still above cap (prevents unbounded memory growth under spoofed floods)
  if (buckets.size >= MAX_BUCKETS) {
    const excess = buckets.size - Math.floor(MAX_BUCKETS * 0.8);
    let removed = 0;
    for (const key of buckets.keys()) {
      buckets.delete(key);
      removed++;
      if (removed >= excess) break;
    }
  }
}

export function resetRateLimitStore(): void {
  buckets.clear();
  lastPrune = Date.now();
}

export function checkRateLimit(opts: {
  key: string;
  limit: number;
  windowMs: number;
  ipAddress?: string;
  route?: string;
}): { allowed: boolean; remaining: number; retryAfterSec: number } {
  const now = Date.now();
  prune(now, Math.max(opts.windowMs, 300_000));

  let bucket = buckets.get(opts.key);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(opts.key, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((t) => now - t < opts.windowMs);

  if (bucket.timestamps.length >= opts.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((opts.windowMs - (now - oldest)) / 1000));
    writeSecurityLog({
      severity: "warning",
      category: "security",
      action: "security.rate_limit.hit",
      ipAddress: opts.ipAddress ?? null,
      metadata: { key: opts.key, route: opts.route ?? "unknown", limit: opts.limit },
    });
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  bucket.timestamps.push(now);
  return {
    allowed: true,
    remaining: Math.max(0, opts.limit - bucket.timestamps.length),
    retryAfterSec: 0,
  };
}

/**
 * Extracts client IP safely. Only trusts proxy forwarding headers (CF-Connecting-IP,
 * X-Real-IP, X-Forwarded-For) when TRUST_PROXY=true (e.g. behind Caddy / Cloudflare).
 * Without a trusted proxy, ignores spoofable client-supplied headers.
 */
export function getClientIp(headers: Headers): string {
  const trustProxy = process.env.TRUST_PROXY === "true" || process.env.TRUST_PROXY === "1";
  if (!trustProxy) {
    return "127.0.0.1";
  }

  const cf = headers.get("cf-connecting-ip");
  if (cf) return cf.trim().slice(0, 64);

  const realIp = headers.get("x-real-ip");
  if (realIp) return realIp.trim().slice(0, 64);

  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((p) => p.trim())
      .filter(Boolean);
    // Rightmost entry is appended by the trusted reverse proxy (cannot be spoofed by client)
    return (parts[parts.length - 1] ?? "127.0.0.1").slice(0, 64);
  }

  return "127.0.0.1";
}
