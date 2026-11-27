const LOCAL_DEV_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;

/**
 * Builds strict CORS headers for public ingest & form submission endpoints.
 * In production, only exact origins listed in CLIENT_SITE_ORIGIN (comma-separated)
 * are allowed — arbitrary Origin reflection is strictly forbidden.
 */
export function buildPublicCorsHeaders(req: Request): Record<string, string> {
  const configured = (process.env.CLIENT_SITE_ORIGIN ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  const origin = req.headers.get("origin")?.trim() ?? "";

  let allowOrigin = "";
  if (configured.length > 0) {
    if (origin && configured.includes(origin)) {
      allowOrigin = origin;
    } else if (!origin) {
      allowOrigin = configured[0] ?? "";
    }
  } else if (process.env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN_RE.test(origin)) {
    allowOrigin = origin;
  }

  return {
    ...(allowOrigin ? { "Access-Control-Allow-Origin": allowOrigin, Vary: "Origin" } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-CRN-Site-Key",
  };
}

export function isOriginAllowedForPublicPost(req: Request): boolean {
  const origin = req.headers.get("origin")?.trim();
  if (!origin) return true; // non-CORS same-origin or server-to-server call

  const configured = (process.env.CLIENT_SITE_ORIGIN ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  if (configured.length > 0) {
    return configured.includes(origin);
  }
  return process.env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN_RE.test(origin);
}

/**
 * Safely reads a JSON body while enforcing a hard byte limit to prevent memory DoS.
 */
export async function readJsonWithLimit(
  req: Request,
  maxBytes: number,
): Promise<{ ok: true; data: unknown } | { ok: false; status: 400 | 413; error: string }> {
  const contentLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return { ok: false, status: 400, error: "Invalid payload." };
  }

  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { ok: false, status: 413, error: "Payload too large." };
  }

  try {
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON." };
  }
}

export function parseUserAgent(ua: string): {
  deviceType: "mobile" | "tablet" | "desktop";
  browser: string;
  os: string;
} {
  const deviceType = /Mobi|Android|iPhone/i.test(ua)
    ? "mobile"
    : /iPad|Tablet/i.test(ua)
      ? "tablet"
      : "desktop";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "Other";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Mac OS X/.test(ua)
      ? "macOS"
      : /Android/.test(ua)
        ? "Android"
        : /iPhone|iPad/.test(ua)
          ? "iOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "Other";
  return { deviceType, browser, os };
}

export function parseIntParam(
  raw: string | null,
  fallback: number,
  min: number,
  max: number,
): number {
  if (raw === null || raw.trim() === "") return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}
