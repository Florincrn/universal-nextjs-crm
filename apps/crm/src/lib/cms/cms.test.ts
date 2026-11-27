import test from "node:test";
import assert from "node:assert/strict";
import { createDbContext } from "@/db";
import {
  getLatestPublishedSnapshot,
  getPendingChanges,
  publishAllDrafts,
  rollbackToVersion,
} from "./publish";

test("CMS draft -> publish -> update -> rollback restores exact previous snapshot", async () => {
  const { sqlite } = createDbContext(":memory:");
  const actor = { id: null, email: "admin@example.com", ipAddress: "127.0.0.1" };

  // 1. Edit draft field
  sqlite
    .prepare(`UPDATE content_fields SET draft_value = ? WHERE key = 'home.heroHeadline'`)
    .run("Headline Version 1");

  const pending1 = getPendingChanges(sqlite);
  assert.equal(pending1.length, 1);
  assert.equal(pending1[0].key, "home.heroHeadline");

  // 2. Publish v1
  const pub1 = await publishAllDrafts(actor, sqlite);
  assert.equal(pub1.versionNumber, 1);
  assert.equal(getPendingChanges(sqlite).length, 0);
  assert.equal(getLatestPublishedSnapshot(sqlite).pages.home.heroHeadline, "Headline Version 1");

  // 3. Edit and publish v2
  sqlite
    .prepare(`UPDATE content_fields SET draft_value = ? WHERE key = 'home.heroHeadline'`)
    .run("Headline Version 2");
  const pub2 = await publishAllDrafts(actor, sqlite);
  assert.equal(pub2.versionNumber, 2);
  assert.equal(getLatestPublishedSnapshot(sqlite).pages.home.heroHeadline, "Headline Version 2");

  // 4. Rollback to v1 -> creates v3 with v1 content
  const rb = await rollbackToVersion(1, actor, sqlite);
  assert.equal(rb.versionNumber, 3);
  assert.equal(getLatestPublishedSnapshot(sqlite).pages.home.heroHeadline, "Headline Version 1");

  sqlite.close();
});
