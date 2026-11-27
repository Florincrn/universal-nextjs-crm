import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { getMediaDir } from "@/lib/cms/media";

export async function GET(_req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(id)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const { sqlite } = getDb();
  const row = sqlite
    .prepare(`SELECT filename, mime_type FROM media_assets WHERE id = ? LIMIT 1`)
    .get(id) as { filename: string; mime_type: string } | undefined;

  if (!row) {
    return new NextResponse("Not found", { status: 404 });
  }

  const filePath = path.join(getMediaDir(), path.basename(row.filename));
  if (!fs.existsSync(filePath)) {
    return new NextResponse("Not found", { status: 404 });
  }

  const bytes = fs.readFileSync(filePath);
  const isPdf = row.mime_type === "application/pdf";
  const safeName = path.basename(row.filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  return new NextResponse(bytes, {
    headers: {
      "Content-Type": row.mime_type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
      ...(isPdf ? { "Content-Disposition": `attachment; filename="${safeName}"` } : {}),
    },
  });
}
