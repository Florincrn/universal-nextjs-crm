import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { parseIntParam } from "@/lib/security/cors";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canViewSecurityLogs,
  });
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const severity = url.searchParams.get("severity") ?? "";
  const category = url.searchParams.get("category") ?? "";
  const q = (url.searchParams.get("q") ?? "").trim();
  const limit = parseIntParam(url.searchParams.get("limit"), 50, 10, 200);
  const offset = parseIntParam(url.searchParams.get("offset"), 0, 0, 100_000);

  const where: string[] = [];
  const params: unknown[] = [];

  if (severity && ["info", "warning", "critical"].includes(severity)) {
    where.push("severity = ?");
    params.push(severity);
  }
  if (category) {
    where.push("category = ?");
    params.push(category);
  }
  if (q) {
    where.push("(action LIKE ? OR actor_email LIKE ? OR ip_address LIKE ? OR resource_id LIKE ?)");
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const { sqlite } = getDb();

  const totalRow = sqlite
    .prepare(`SELECT COUNT(*) AS c FROM security_logs ${clause}`)
    .get(...params) as { c: number };

  const items = sqlite
    .prepare(
      `SELECT id, timestamp, severity, category, action,
              actor_id AS actorId, actor_email AS actorEmail,
              ip_address AS ipAddress, user_agent AS userAgent,
              resource_type AS resourceType, resource_id AS resourceId,
              before_json AS beforeJson, after_json AS afterJson,
              metadata_json AS metadataJson, prev_hash AS prevHash, entry_hash AS entryHash
       FROM security_logs
       ${clause}
       ORDER BY id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, offset);

  return NextResponse.json({
    total: totalRow?.c ?? 0,
    limit,
    offset,
    items,
  });
}
