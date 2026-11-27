export interface CrnTrackerOptions {
  /** Base URL of the CRNWeb CRM instance, e.g. https://crm.example.com */
  crmUrl: string;
  /** Optional GA4 Measurement ID (G-XXXXXXXXXX) for hybrid forwarding + Consent Mode v2 */
  ga4MeasurementId?: string;
  /** Flush interval in ms (default 4000ms) */
  flushIntervalMs?: number;
}

interface QueuedEvent {
  eventType: "pageview" | "click" | "form_start" | "form_submit" | "custom";
  path: string;
  target: string;
  meta?: Record<string, unknown>;
  referrer?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  ts: number;
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    crnConsent?: {
      grant: (scope?: "analytics" | "all") => void;
      deny: () => void;
    };
  }
}

// Tracks form slugs submitted via submitCrnForm() in the current tick so the
// passive DOM submit listener does not double-count `form_submit` events.
const serverHandledForms = new Set<string>();

/**
 * Lightweight (<3KB) first-party + GA4 Consent Mode v2 browser tracker.
 * Automatically captures:
 * - pageviews
 * - clicks on any element with `data-track="cta_name"` (works on RSC HTML without onClick!)
 * - form starts & submits on forms with `data-track-form="form_slug"`
 */
export function initCrnTracker(opts: CrnTrackerOptions): {
  track: (target: string, meta?: Record<string, unknown>) => void;
  trackPageview: (path?: string) => void;
  destroy: () => void;
} {
  if (typeof window === "undefined") {
    return { track: () => {}, trackPageview: () => {}, destroy: () => {} };
  }

  const endpoint = `${opts.crmUrl.replace(/\/$/, "")}/api/ingest`;
  const queue: QueuedEvent[] = [];
  const startedForms = new Set<string>();

  function getUtm() {
    const sp = new URLSearchParams(window.location.search);
    return {
      utmSource: sp.get("utm_source") ?? "",
      utmMedium: sp.get("utm_medium") ?? "",
      utmCampaign: sp.get("utm_campaign") ?? "",
    };
  }

  function flush() {
    if (queue.length === 0) return;
    const batch = queue.splice(0, 50);
    const body = JSON.stringify({ events: batch });
    if (navigator.sendBeacon) {
      // text/plain is CORS-safelisted (no preflight blocked on page unload);
      // /api/ingest parses raw text as JSON.
      const blob = new Blob([body], { type: "text/plain;charset=UTF-8" });
      navigator.sendBeacon(endpoint, blob);
    } else {
      void fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        body,
        keepalive: true,
      }).catch(() => {});
    }
  }

  function enqueue(
    ev: Omit<QueuedEvent, "ts" | "referrer" | "utmSource" | "utmMedium" | "utmCampaign">,
  ) {
    const utm = getUtm();
    queue.push({
      ...ev,
      referrer: document.referrer || "",
      ...utm,
      ts: Date.now(),
    });

    // Forward to GA4 if configured
    if (opts.ga4MeasurementId && typeof window.gtag === "function") {
      if (ev.eventType === "pageview") {
        window.gtag("event", "page_view", { page_path: ev.path });
      } else {
        window.gtag("event", ev.target || ev.eventType, {
          crn_event_type: ev.eventType,
          page_path: ev.path,
          ...(ev.meta ?? {}),
        });
      }
    }

    if (queue.length >= 10) flush();
  }

  // Optional GA4 Google Consent Mode v2 bootstrap (defaults denied for GDPR RO)
  if (opts.ga4MeasurementId) {
    window.dataLayer = window.dataLayer || [];
    window.gtag = function gtag(...args: unknown[]) {
      window.dataLayer?.push(args);
    };
    window.gtag("consent", "default", {
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
      analytics_storage: "denied",
    });
    window.gtag("js", new Date());
    window.gtag("config", opts.ga4MeasurementId, { send_page_view: false });

    const script = document.createElement("script");
    script.async = true;
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(opts.ga4MeasurementId)}`;
    document.head.appendChild(script);

    window.crnConsent = {
      grant(scope = "analytics") {
        window.gtag?.("consent", "update", {
          analytics_storage: "granted",
          ...(scope === "all"
            ? {
                ad_storage: "granted",
                ad_user_data: "granted",
                ad_personalization: "granted",
              }
            : {}),
        });
      },
      deny() {
        window.gtag?.("consent", "update", {
          analytics_storage: "denied",
          ad_storage: "denied",
          ad_user_data: "denied",
          ad_personalization: "denied",
        });
      },
    };
  }

  function onClick(e: MouseEvent) {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-track]");
    if (!el) return;
    const target = el.getAttribute("data-track") ?? "";
    if (!target) return;
    let meta: Record<string, unknown> | undefined;
    const rawMeta = el.getAttribute("data-track-meta");
    if (rawMeta) {
      try {
        meta = JSON.parse(rawMeta) as Record<string, unknown>;
      } catch {
        // ignore invalid json
      }
    }
    enqueue({ eventType: "click", path: window.location.pathname, target, meta });
  }

  function onFocusIn(e: FocusEvent) {
    const form = (e.target as HTMLElement | null)?.closest<HTMLFormElement>("[data-track-form]");
    if (!form) return;
    const slug = form.getAttribute("data-track-form") ?? "";
    if (!slug || startedForms.has(slug)) return;
    startedForms.add(slug);
    enqueue({ eventType: "form_start", path: window.location.pathname, target: slug });
  }

  function onSubmit(e: SubmitEvent) {
    const form = (e.target as HTMLElement | null)?.closest<HTMLFormElement>("[data-track-form]");
    if (!form) return;
    const slug = form.getAttribute("data-track-form") ?? "";
    if (!slug) return;
    // Defer 1 tick so if submitCrnForm() ran in the form's onSubmit handler
    // (which logs form_submit server-side), we skip the duplicate client event.
    window.setTimeout(() => {
      if (serverHandledForms.has(slug)) return;
      enqueue({ eventType: "form_submit", path: window.location.pathname, target: slug });
      flush();
    }, 0);
  }

  function onVisibilityChange() {
    if (document.visibilityState === "hidden") flush();
  }

  document.addEventListener("click", onClick, { passive: true });
  document.addEventListener("focusin", onFocusIn, { passive: true });
  document.addEventListener("submit", onSubmit, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);
  const timer = window.setInterval(flush, opts.flushIntervalMs ?? 4000);

  enqueue({ eventType: "pageview", path: window.location.pathname, target: "" });

  return {
    track(target, meta) {
      enqueue({ eventType: "custom", path: window.location.pathname, target, meta });
    },
    trackPageview(path = window.location.pathname) {
      enqueue({ eventType: "pageview", path, target: "" });
    },
    destroy() {
      flush();
      window.clearInterval(timer);
      document.removeEventListener("click", onClick);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("submit", onSubmit);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}

/**
 * Helper to submit a client website form directly to the CRNWeb CRM Leads Inbox.
 */
export async function submitCrnForm(opts: {
  crmUrl: string;
  formSlug: string;
  fields: Record<string, string>;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  serverHandledForms.add(opts.formSlug);
  if (typeof window !== "undefined") {
    window.setTimeout(() => serverHandledForms.delete(opts.formSlug), 2000);
  }
  const sp = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const res = await fetch(
    `${opts.crmUrl.replace(/\/$/, "")}/api/v1/forms/${encodeURIComponent(opts.formSlug)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...opts.fields,
        _path: typeof window !== "undefined" ? window.location.pathname : "/",
        _utmSource: sp?.get("utm_source") ?? "",
        _utmMedium: sp?.get("utm_medium") ?? "",
        _utmCampaign: sp?.get("utm_campaign") ?? "",
      }),
    },
  );
  return (await res.json()) as { ok: boolean; id?: string; error?: string };
}
