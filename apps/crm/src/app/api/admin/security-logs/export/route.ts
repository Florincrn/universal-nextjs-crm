import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { requireApiAuth } from "@/lib/security/auth";
import { writeSecurityLog } from "@/lib/security/audit";
import { getClientIp } from "@/lib/security/rate-limit";
import { csvCell } from "@/lib/security/csv";

export async function GET(req: Request) {
  const auth = await requireApiAuth(req, {
    checkPermission: (p) => p.canViewSecurityLogs,
  });
  if ("error" in auth) return auth.error;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "json";

  const { sqlite } = getDb();
  const rows = sqlite
    .prepare(
      `SELECT id, timestamp, severity, category, action, actor_email, ip_address,
              resource_type, resource_id, prev_hash, entry_hash
       FROM security_logs
       ORDER BY id DESC
       LIMIT 5000`,
    )
    .all() as Array<Record<string, unknown>>;

  writeSecurityLog({
    severity: "info",
    category: "security",
    action: "security.logs.exported",
    actorId: auth.session.user.id,
    actorEmail: auth.session.user.email,
    ipAddress: getClientIp(req.headers),
    metadata: { format, count: rows.length },
  });

  const stamp = new Date().toISOString().slice(0, 10);

  if (format === "csv") {
    const header = [
      "id",
      "timestamp",
      "severity",
      "category",
      "action",
      "actor_email",
      "ip_address",
      "resource_type",
      "resource_id",
      "prev_hash",
      "entry_hash",
    ];
    const lines = [
      header.join(","),
      ...rows.map((r) => header.map((h) => csvCell(r[h])).join(",")),
    ];
    return new NextResponse(lines.join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="security-logs-${stamp}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return new NextResponse(JSON.stringify(rows, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="security-logs-${stamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
