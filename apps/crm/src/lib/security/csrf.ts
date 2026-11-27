import { NextResponse } from "next/server";

/**
 * Enforces strict Same-Origin + Fetch Metadata CSRF protection on all cookie-authenticated
 * mutating requests (POST, PUT, PATCH, DELETE).
 * Rejects cross-site, subdomain same-site, and missing Origin/Referer/Sec-Fetch-Site headers.
 */
export function verifySameOriginCsrf(req: Request): NextResponse | null {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
    return null;
  }

  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return NextResponse.json({ error: "Request blocked (cross-site CSRF)." }, { status: 403 });
  }

  const host = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "")
    .split(",")[0]
    ?.trim()
    .toLowerCase();

  const origin = req.headers.get("origin");
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!host || originHost !== host) {
        return NextResponse.json(
          { error: "Invalid Origin for mutating request." },
          { status: 403 },
        );
      }
      return null;
    } catch {
      return NextResponse.json({ error: "Invalid Origin header." }, { status: 403 });
    }
  }

  const referer = req.headers.get("referer");
  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      if (!host || refHost !== host) {
        return NextResponse.json(
          { error: "Invalid Referer for mutating request." },
          { status: 403 },
        );
      }
      return null;
    } catch {
      return NextResponse.json({ error: "Invalid Referer header." }, { status: 403 });
    }
  }

  if (fetchSite === "same-origin") {
    return null;
  }

  return NextResponse.json(
    { error: "Missing Origin header for mutating request (CSRF)." },
    { status: 403 },
  );
}
