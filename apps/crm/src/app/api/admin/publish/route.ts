import { NextResponse } from "next/server";
import { z } from "zod";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { getPendingChanges, publishAllDrafts, rollbackToVersion } from "@/lib/cms/publish";
import { getClientIp } from "@/lib/security/rate-limit";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req);
  if ("error" in auth) return auth.error;

  const { sqlite } = getDb();
  const pending = getPendingChanges(sqlite);
  const snapshots = sqlite
    .prepare(
      `SELECT ps.id, ps.version_number AS versionNumber, ps.diff_summary_json AS diffSummaryJson,
              ps.published_at AS publishedAt, ps.revalidate_status AS revalidateStatus,
              ps.revalidate_note AS revalidateNote, u.email AS publishedByEmail
       FROM publish_snapshots ps
       LEFT JOIN users u ON u.id = ps.published_by
       ORDER BY ps.version_number DESC
       LIMIT 25`,
    )
    .all() as Array<{
    id: string;
    versionNumber: number;
    diffSummaryJson: string;
    publishedAt: number;
    revalidateStatus: string;
    revalidateNote: string | null;
    publishedByEmail: string | null;
  }>;

  return NextResponse.json({
    canPublish: auth.session.user.permissions.canPublish,
    pending,
    snapshots: snapshots.map((s) => ({
      ...s,
      diffSummary: JSON.parse(s.diffSummaryJson),
    })),
  });
}

const PublishActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("publish") }),
  z.object({ action: z.literal("rollback"), versionNumber: z.number().int().positive() }),
]);

export async function POST(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canPublish,
  });
  if ("error" in auth) return auth.error;

  const body = await req.json().catch(() => null);
  const parsed = PublishActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid publish action." }, { status: 400 });
  }

  const actor = {
    id: auth.session.user.id,
    email: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
  };

  try {
    if (parsed.data.action === "publish") {
      const result = await publishAllDrafts(actor);
      return NextResponse.json({ ok: true, ...result });
    }
    const result = await rollbackToVersion(parsed.data.versionNumber, actor);
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Operation failed." },
      { status: 400 },
    );
  }
}
