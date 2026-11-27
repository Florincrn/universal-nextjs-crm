import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { canAccessSection } from "@/lib/security/rbac";
import {
  findAllMediaReferences,
  findMediaReferences,
  getMediaDir,
  processAndSaveMedia,
} from "@/lib/cms/media";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "media", "read"),
  });
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, filename, original_name AS originalName, mime_type AS mimeType,
              size_bytes AS sizeBytes, width, height, alt_text AS altText, created_at AS createdAt
       FROM media_assets ORDER BY created_at DESC`,
    )
    .all() as Array<{
    id: string;
    filename: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    width: number | null;
    height: number | null;
    altText: string;
    createdAt: number;
  }>;

  const refsMap = findAllMediaReferences(
    rows.map((r) => r.id),
    sqlite,
  );

  return NextResponse.json({
    assets: rows.map((r) => ({
      ...r,
      url: `/api/v1/media/${r.id}`,
      references: refsMap.get(r.id) ?? [],
    })),
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "media", "write"),
  });
  if ("error" in auth) return auth.error;

  const formData = await req.formData().catch(() => null);
  const file = formData?.get("file");
  const altText = String(formData?.get("altText") ?? "");

  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing file." }, { status: 400 });
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const saved = await processAndSaveMedia({
      buffer,
      originalName: file.name || "upload",
      altText,
      uploadedBy: auth.session.user.id,
    });

    writeSecurityLog({
      severity: "info",
      category: "media",
      action: "media.uploaded",
      actorId: auth.session.user.id,
      actorEmail: auth.session.user.email,
      ipAddress: getClientIp(req.headers),
      resourceType: "media_asset",
      resourceId: saved.id,
      metadata: { mimeType: saved.mimeType, sizeBytes: saved.sizeBytes },
    });

    return NextResponse.json({ ok: true, asset: saved });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed." },
      { status: 400 },
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => canAccessSection(p, "media", "write"),
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "Missing id." }, { status: 400 });

  const { sqlite } = getDb();
  const refs = findMediaReferences(id, sqlite);
  if (refs.length > 0) {
    return NextResponse.json(
      {
        error: `File is referenced in ${refs.length} place(s) (${refs.slice(0, 3).join(", ")}) and cannot be deleted.`,
      },
      { status: 409 },
    );
  }

  const row = sqlite.prepare(`SELECT filename FROM media_assets WHERE id = ? LIMIT 1`).get(id) as
    { filename: string } | undefined;

  if (!row) {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }

  sqlite.prepare(`DELETE FROM media_assets WHERE id = ?`).run(id);
  const diskPath = path.join(getMediaDir(), path.basename(row.filename));
  if (fs.existsSync(diskPath)) {
    fs.unlinkSync(diskPath);
  }

  writeSecurityLog({
    severity: "warning",
    category: "media",
    action: "media.deleted",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    resourceType: "media_asset",
    resourceId: id,
  });

  return NextResponse.json({ ok: true });
}
