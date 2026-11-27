#!/usr/bin/env node
/**
 * Encrypted AES-256-GCM Backup & Restore utility for CRNWeb CRM (SQLite + Media).
 *
 * Usage:
 *   CRM_BACKUP_KEY=<64-hex> node deploy/encrypted-backup.mjs backup ./apps/crm/data ./backups/backup-2026.enc
 *   CRM_BACKUP_KEY=<64-hex> node deploy/encrypted-backup.mjs restore ./backups/backup-2026.enc ./restore-dir
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const [, , command, src, dst] = process.argv;
const keyHex = process.env.CRM_BACKUP_KEY?.trim();

if (!command || !src || !dst || !["backup", "restore"].includes(command)) {
  console.error(
    "Usage: CRM_BACKUP_KEY=<64-hex> node deploy/encrypted-backup.mjs <backup|restore> <src> <dst>",
  );
  process.exit(1);
}

if (!keyHex || !/^[0-9a-fA-F]{64}$/.test(keyHex)) {
  console.error("CRM_BACKUP_KEY must be a 64-character hex string (32 bytes).");
  process.exit(1);
}

const key = Buffer.from(keyHex, "hex");

function collectFiles(rootDir, current = "") {
  const full = path.join(rootDir, current);
  const results = [];
  for (const entry of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = path.join(current, entry.name);
    // Never include local.key inside encrypted archive (keep master key offline separately)
    if (rel === "local.key") continue;
    if (entry.isDirectory()) {
      results.push(...collectFiles(rootDir, rel));
    } else if (entry.isFile()) {
      results.push({
        path: rel.replace(/\\/g, "/"),
        dataBase64: fs.readFileSync(path.join(rootDir, rel)).toString("base64"),
      });
    }
  }
  return results;
}

if (command === "backup") {
  const files = collectFiles(src);
  const payload = zlib.gzipSync(
    Buffer.from(JSON.stringify({ version: 1, createdAt: new Date().toISOString(), files })),
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
  const tag = cipher.getAuthTag();

  fs.mkdirSync(path.dirname(path.resolve(dst)), { recursive: true });
  fs.writeFileSync(dst, Buffer.concat([Buffer.from("CRNBK1"), iv, tag, encrypted]));
  console.log(
    `Encrypted backup written to ${dst} (${files.length} files, ${encrypted.length} bytes).`,
  );
} else {
  const raw = fs.readFileSync(src);
  if (raw.subarray(0, 6).toString("ascii") !== "CRNBK1") {
    console.error("Invalid backup archive header.");
    process.exit(1);
  }
  const iv = raw.subarray(6, 18);
  const tag = raw.subarray(18, 34);
  const data = raw.subarray(34);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
  const parsed = JSON.parse(zlib.gunzipSync(decrypted).toString("utf8"));

  fs.mkdirSync(dst, { recursive: true });
  const resolvedDst = path.resolve(dst);
  for (const file of parsed.files) {
    const target = path.resolve(resolvedDst, file.path);
    if (target !== resolvedDst && !target.startsWith(resolvedDst + path.sep)) {
      throw new Error(`Unsafe archive path: ${file.path}`);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, Buffer.from(file.dataBase64, "base64"));
  }
  console.log(`Restored ${parsed.files.length} files into ${dst}.`);
}
