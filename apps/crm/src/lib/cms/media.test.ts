import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createDbContext } from "@/db";
import { findAllMediaReferences, processAndSaveMedia } from "./media";

test("findAllMediaReferences resolves page and collection references in batch", () => {
  const { sqlite } = createDbContext(":memory:");
  const now = Date.now();

  sqlite
    .prepare(
      `INSERT OR REPLACE INTO content_fields (key, draft_value, published_value, updated_at)
       VALUES ('home.heroImage', '/api/v1/media/med_used1', '', ?)`,
    )
    .run(now);

  sqlite
    .prepare(
      `INSERT INTO collection_items (id, collection_slug, slug, sort_order, status, draft_data_json, created_at, updated_at)
       VALUES ('itm_1', 'services', 'web', 0, 'draft', '{"image":"/api/v1/media/med_used1"}', ?, ?)`,
    )
    .run(now, now);

  const refs = findAllMediaReferences(["med_used1", "med_unused"], sqlite);
  assert.equal(refs.get("med_used1")?.length, 2);
  assert.deepEqual(refs.get("med_unused"), []);

  sqlite.close();
});

test("processAndSaveMedia rejects SVG/HTML payloads disguised as images", async () => {
  const svgPayload = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
  );
  await assert.rejects(
    () =>
      processAndSaveMedia({
        buffer: svgPayload,
        originalName: "evil.png",
        uploadedBy: null,
      }),
    /unsupported/i,
  );
});

test("encrypted-backup.mjs encrypts, restores intact, and skips local.key", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "crnweb-bk-"));
  const srcDir = path.join(tmpRoot, "src");
  const dstDir = path.join(tmpRoot, "dst");
  const archive = path.join(tmpRoot, "backup.enc");
  fs.mkdirSync(srcDir, { recursive: true });
  fs.writeFileSync(path.join(srcDir, "sample.txt"), "hello-crm-backup");
  fs.writeFileSync(path.join(srcDir, "local.key"), "must-never-be-archived");

  const script = path.resolve(process.cwd(), "..", "..", "deploy", "encrypted-backup.mjs");
  const env = { ...process.env, CRM_BACKUP_KEY: "a".repeat(64) };

  try {
    execFileSync(process.execPath, [script, "backup", srcDir, archive], { env });
    execFileSync(process.execPath, [script, "restore", archive, dstDir], { env });

    assert.equal(fs.readFileSync(path.join(dstDir, "sample.txt"), "utf8"), "hello-crm-backup");
    assert.equal(fs.existsSync(path.join(dstDir, "local.key")), false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
