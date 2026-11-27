import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import type Database from "better-sqlite3";
import { getDb } from "@/db";
import { randomId, sha256Hex } from "@/lib/security/crypto";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function getMediaDir(): string {
  const dir = path.join(process.cwd(), "data", "media");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function detectMimeFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  // GIF
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return "image/gif";
  }
  // WebP
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") {
    return "image/webp";
  }
  // PDF
  if (buf.toString("ascii", 0, 4) === "%PDF") {
    return "application/pdf";
  }
  return null;
}

export async function processAndSaveMedia(opts: {
  buffer: Buffer;
  originalName: string;
  altText?: string;
  uploadedBy: string | null;
}): Promise<{
  id: string;
  url: string;
  mimeType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}> {
  if (opts.buffer.length === 0 || opts.buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error("File exceeds the 10 MB limit or is empty.");
  }

  const detectedMime = detectMimeFromMagicBytes(opts.buffer);
  if (!detectedMime) {
    throw new Error("Unsupported file type. Allowed: PNG, JPG, WebP, GIF, PDF.");
  }

  const id = randomId("med");
  const mediaDir = getMediaDir();
  const safeBase = id;

  let finalBuffer = opts.buffer;
  let finalMime = detectedMime;
  let ext = detectedMime === "application/pdf" ? "pdf" : "webp";
  let width: number | null = null;
  let height: number | null = null;

  if (detectedMime.startsWith("image/") && detectedMime !== "image/gif") {
    // Re-encode via Sharp: strips EXIF/GPS metadata & optimizes to WebP
    const img = sharp(opts.buffer, { failOn: "truncated" }).rotate();
    const meta = await img.metadata();
    const resized =
      meta.width && meta.width > 2400 ? img.resize({ width: 2400, withoutEnlargement: true }) : img;
    finalBuffer = await resized.webp({ quality: 84 }).toBuffer();
    const outMeta = await sharp(finalBuffer).metadata();
    width = outMeta.width ?? null;
    height = outMeta.height ?? null;
    finalMime = "image/webp";
    ext = "webp";
  } else if (detectedMime === "image/gif") {
    ext = "gif";
  }

  const filename = `${safeBase}.${ext}`;
  const fullPath = path.join(mediaDir, filename);
  fs.writeFileSync(fullPath, finalBuffer);

  const hash = sha256Hex(finalBuffer);
  const { sqlite } = getDb();
  sqlite
    .prepare(
      `INSERT INTO media_assets (
        id, filename, original_name, mime_type, size_bytes,
        width, height, variants_json, alt_text, sha256, uploaded_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)`,
    )
    .run(
      id,
      filename,
      opts.originalName.slice(0, 200),
      finalMime,
      finalBuffer.length,
      width,
      height,
      (opts.altText ?? "").slice(0, 240),
      hash,
      opts.uploadedBy,
      Date.now(),
    );

  return {
    id,
    url: `/api/v1/media/${id}`,
    mimeType: finalMime,
    sizeBytes: finalBuffer.length,
    width,
    height,
  };
}

export function findMediaReferences(assetId: string, sqliteOverride?: Database.Database): string[] {
  return findAllMediaReferences([assetId], sqliteOverride).get(assetId) ?? [];
}

/**
 * Batch-resolves media asset references in 2 queries total (instead of 2*N per asset).
 */
export function findAllMediaReferences(
  assetIds: string[],
  sqliteOverride?: Database.Database,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const id of assetIds) map.set(id, []);
  if (assetIds.length === 0) return map;

  const sqlite = sqliteOverride ?? getDb().sqlite;
  const needles = assetIds.map((id) => ({ id, marker: `/api/v1/media/${id}` }));

  const fields = sqlite
    .prepare(
      `SELECT key, draft_value, published_value FROM content_fields
       WHERE draft_value LIKE '%/api/v1/media/%' OR published_value LIKE '%/api/v1/media/%'`,
    )
    .all() as Array<{ key: string; draft_value: string; published_value: string }>;

  for (const f of fields) {
    for (const n of needles) {
      if (f.draft_value.includes(n.marker) || f.published_value.includes(n.marker)) {
        map.get(n.id)?.push(`Page: ${f.key}`);
      }
    }
  }

  const items = sqlite
    .prepare(
      `SELECT collection_slug, slug, draft_data_json, published_data_json FROM collection_items
       WHERE draft_data_json LIKE '%/api/v1/media/%' OR published_data_json LIKE '%/api/v1/media/%'`,
    )
    .all() as Array<{
    collection_slug: string;
    slug: string;
    draft_data_json: string;
    published_data_json: string | null;
  }>;

  for (const i of items) {
    for (const n of needles) {
      if (
        i.draft_data_json.includes(n.marker) ||
        (i.published_data_json?.includes(n.marker) ?? false)
      ) {
        map.get(n.id)?.push(`Collection: ${i.collection_slug}/${i.slug}`);
      }
    }
  }

  return map;
}
