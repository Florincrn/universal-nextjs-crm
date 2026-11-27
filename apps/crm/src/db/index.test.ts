import test from "node:test";
import assert from "node:assert/strict";
import { createDbContext } from "./index";

test("SQLite WAL bootstrap creates all tables and seeds cms.config.ts defaults", () => {
  const { sqlite } = createDbContext(":memory:");

  const tables = sqlite
    .prepare(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )
    .all() as Array<{ name: string }>;

  const tableNames = new Set(tables.map((t) => t.name));
  for (const required of [
    "users",
    "sessions",
    "content_fields",
    "collection_items",
    "media_assets",
    "publish_snapshots",
    "analytics_events",
    "funnels",
    "ga4_config",
    "ga4_cache",
    "leads",
    "security_logs",
    "alert_channels",
  ]) {
    assert.ok(tableNames.has(required), `Missing table: ${required}`);
  }

  const seeded = sqlite
    .prepare(
      `SELECT key, draft_value, published_value FROM content_fields WHERE key = 'home.heroHeadline'`,
    )
    .get() as { key: string; draft_value: string; published_value: string } | undefined;

  assert.ok(seeded, "Expected default field home.heroHeadline to be seeded");
  assert.equal(seeded.draft_value, seeded.published_value);

  sqlite.close();
});
