import test from "node:test";
import assert from "node:assert/strict";
import { createDbContext } from "@/db";
import { evaluateFunnel, type FunnelStep } from "./funnel-engine";

test("evaluateFunnel calculates strict chronological conversion, drop-off, and median time", () => {
  const { sqlite } = createDbContext(":memory:");
  const base = Date.now() - 3600_000;
  const ins = sqlite.prepare(`
    INSERT INTO analytics_events (
      session_id, event_type, path, target, utm_source, device_type, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  // Session 1: completes all 3 steps (30s then 60s)
  ins.run("s1", "pageview", "/services", "", "google", "desktop", base);
  ins.run("s1", "click", "/services", "cta_quote", "google", "desktop", base + 30_000);
  ins.run("s1", "form_submit", "/contact", "quote", "google", "desktop", base + 90_000);

  // Session 2: stops at step 2 (drop-off at form)
  ins.run("s2", "pageview", "/services", "", "meta", "mobile", base);
  ins.run("s2", "click", "/services", "cta_quote", "meta", "mobile", base + 50_000);

  // Session 3: out-of-order (click BEFORE pageview) -> should only count step 1
  ins.run("s3", "click", "/services", "cta_quote", "google", "desktop", base);
  ins.run("s3", "pageview", "/services", "", "google", "desktop", base + 10_000);

  // Session 4: completes step 1 + 2, then step 3 AFTER 24h window -> not completed
  ins.run("s4", "pageview", "/services", "", "google", "desktop", base);
  ins.run("s4", "click", "/services", "cta_quote", "google", "desktop", base + 10_000);
  ins.run("s4", "form_submit", "/contact", "quote", "google", "desktop", base + 26 * 3600_000);

  const steps: FunnelStep[] = [
    { id: "1", label: "Viewed Services", eventType: "pageview", path: "/services" },
    { id: "2", label: "Clicked Quote", eventType: "click", target: "cta_quote" },
    { id: "3", label: "Submitted Form", eventType: "form_submit", target: "quote" },
  ];

  const result = evaluateFunnel(
    steps,
    { fromMs: base - 1000, toMs: base + 30 * 3600_000, windowHours: 24 },
    sqlite,
  );

  assert.equal(result.totalEntered, 4);
  assert.equal(result.steps[0].sessions, 4);
  assert.equal(result.steps[1].sessions, 3); // s1, s2, s4 (s3 was out of order)
  assert.equal(result.steps[2].sessions, 1); // only s1 inside 24h window
  assert.equal(result.overallConversionPct, 25);
  assert.equal(result.steps[1].medianSecondsFromPrev, 30); // [10, 30, 50] -> median 30s
  assert.equal(result.steps[2].medianSecondsFromPrev, 60);

  sqlite.close();
});
