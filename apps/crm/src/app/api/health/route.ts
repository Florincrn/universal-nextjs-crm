import { NextResponse } from "next/server";
import { getDb } from "@/db";

export const dynamic = "force-dynamic";

export function GET() {
  const { sqlite } = getDb();
  const row = sqlite.prepare("SELECT 1 AS ok").get() as { ok: number };

  return NextResponse.json({
    status: row?.ok === 1 ? "ok" : "degraded",
    engine: "sqlite-wal",
    timestamp: new Date().toISOString(),
  });
}
