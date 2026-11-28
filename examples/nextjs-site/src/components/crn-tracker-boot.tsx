"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { initCrnTracker } from "@crnweb/sdk/tracker";

export function CrnTrackerBoot() {
  const pathname = usePathname();
  const trackerRef = React.useRef<ReturnType<typeof initCrnTracker> | null>(null);

  React.useEffect(() => {
    const crmUrl = process.env.NEXT_PUBLIC_CRM_URL;
    if (!crmUrl) return;
    const tracker = initCrnTracker({
      crmUrl,
      ga4MeasurementId: process.env.NEXT_PUBLIC_GA4_MEASUREMENT_ID || undefined,
    });
    trackerRef.current = tracker;
    return () => {
      tracker.destroy();
      trackerRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (pathname) {
      trackerRef.current?.trackPageview(pathname);
    }
  }, [pathname]);

  return null;
}
