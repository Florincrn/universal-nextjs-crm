import type Database from "better-sqlite3";
import { getDb } from "@/db";
import { sha256Hex } from "./crypto";
import { dispatchAlerts } from "./alerts";

export type SecuritySeverity = "info" | "warning" | "critical";
export type SecurityCategory =
  "auth" | "rbac" | "content" | "publish" | "media" | "lead" | "api" | "security";

export interface SecurityLogInput {
  severity?: SecuritySeverity;
  category: SecurityCategory;
  action: string;
  actorId?: string | null;
  actorEmail?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  before?: unknown;
  after?: unknown;
  metadata?: Record<string, unknown>;
}

const REDACTED_KEYS = new Set([
  "password",
  "passwordhash",
  "token",
  "tokenhash",
  "secret",
  "totpsecret",
  "totpsecretenc",
  "authorization",
  "cookie",
  "apikey",
  "private_key",
  "serviceaccount",
]);

function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (depth > 5) return "[TRUNCATED]";
  if (typeof value === "string") return value.slice(0, 2000);
  if (typeof value !== "object") return value;
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeForLog(item, depth + 1));
  }
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      clean[k] = "[REDACTED]";
    } else {
      clean[k] = sanitizeForLog(v, depth + 1);
    }
  }
  return clean;
}

function canonicalPayload(row: {
  timestamp: number;
  severity: string;
  category: string;
  action: string;
  actorId: string | null;
  actorEmail: string | null;
  ipAddress: string | null;
  resourceType: string | null;
  resourceId: string | null;
  beforeJson: string | null;
  afterJson: string | null;
  metadataJson: string | null;
}): string {
  return JSON.stringify([
    row.timestamp,
    row.severity,
    row.category,
    row.action,
    row.actorId ?? "",
    row.actorEmail ?? "",
    row.ipAddress ?? "",
    row.resourceType ?? "",
    row.resourceId ?? "",
    row.beforeJson ?? "",
    row.afterJson ?? "",
    row.metadataJson ?? "",
  ]);
}

export function computeEntryHash(prevHash: string, payload: string): string {
  return sha256Hex(`${prevHash}|${payload}`);
}

export function writeSecurityLog(
  input: SecurityLogInput,
  sqliteOverride?: Database.Database,
): { id: number; entryHash: string } {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  const timestamp = Date.now();
  const severity: SecuritySeverity = input.severity ?? "info";

  const beforeJson =
    input.before !== undefined ? JSON.stringify(sanitizeForLog(input.before)) : null;
  const afterJson = input.after !== undefined ? JSON.stringify(sanitizeForLog(input.after)) : null;
  const metadataJson =
    input.metadata !== undefined ? JSON.stringify(sanitizeForLog(input.metadata)) : null;

  const insertTx = sqlite.transaction(() => {
    const last = sqlite
      .prepare(`SELECT entry_hash FROM security_logs ORDER BY id DESC LIMIT 1`)
      .get() as { entry_hash: string } | undefined;

    const prevHash = last?.entry_hash ?? "GENESIS";
    const payload = canonicalPayload({
      timestamp,
      severity,
      category: input.category,
      action: input.action,
      actorId: input.actorId ?? null,
      actorEmail: input.actorEmail ?? null,
      ipAddress: input.ipAddress ?? null,
      resourceType: input.resourceType ?? null,
      resourceId: input.resourceId ?? null,
      beforeJson,
      afterJson,
      metadataJson,
    });
    const entryHash = computeEntryHash(prevHash, payload);

    const res = sqlite
      .prepare(
        `INSERT INTO security_logs (
          timestamp, severity, category, action, actor_id, actor_email,
          ip_address, user_agent, resource_type, resource_id,
          before_json, after_json, metadata_json, prev_hash, entry_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        timestamp,
        severity,
        input.category,
        input.action,
        input.actorId ?? null,
        input.actorEmail ?? null,
        input.ipAddress ?? null,
        input.userAgent ? input.userAgent.slice(0, 300) : null,
        input.resourceType ?? null,
        input.resourceId ?? null,
        beforeJson,
        afterJson,
        metadataJson,
        prevHash,
        entryHash,
      );

    return { id: Number(res.lastInsertRowid), entryHash };
  });

  const result = insertTx.immediate();

  // Fire alerts asynchronously (non-blocking)
  if (!sqliteOverride) {
    void dispatchAlerts(sqlite, {
      event: input.action,
      severity,
      title: `${input.category.toUpperCase()} · ${input.action}`,
      summary: input.actorEmail
        ? `Actor: ${input.actorEmail} · IP: ${input.ipAddress ?? "n/a"}`
        : `IP: ${input.ipAddress ?? "n/a"}`,
      metadata: {
        resource: input.resourceType ? `${input.resourceType}:${input.resourceId ?? ""}` : "-",
        logId: result.id,
      },
    });
  }

  return result;
}

export interface ChainVerificationResult {
  valid: boolean;
  totalChecked: number;
  brokenAtId: number | null;
  reason: string | null;
  lastHash: string;
}

export function verifySecurityLogChain(
  sqliteOverride?: Database.Database,
): ChainVerificationResult {
  const sqlite = sqliteOverride ?? getDb().sqlite;
  // Stream rows with .iterate() so chain verification runs in O(1) RAM even on 100k+ logs
  const iter = sqlite
    .prepare(
      `SELECT id, timestamp, severity, category, action,
              actor_id AS actorId, actor_email AS actorEmail,
              ip_address AS ipAddress, resource_type AS resourceType,
              resource_id AS resourceId, before_json AS beforeJson,
              after_json AS afterJson, metadata_json AS metadataJson,
              prev_hash AS prevHash, entry_hash AS entryHash
       FROM security_logs
       ORDER BY id ASC`,
    )
    .iterate() as IterableIterator<{
    id: number;
    timestamp: number;
    severity: string;
    category: string;
    action: string;
    actorId: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    resourceType: string | null;
    resourceId: string | null;
    beforeJson: string | null;
    afterJson: string | null;
    metadataJson: string | null;
    prevHash: string;
    entryHash: string;
  }>;

  let expectedPrev = "GENESIS";
  let checked = 0;
  for (const row of iter) {
    checked++;
    if (row.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalChecked: checked,
        brokenAtId: row.id,
        reason: `prev_hash mismatch at log #${row.id}`,
        lastHash: expectedPrev,
      };
    }
    const expectedHash = computeEntryHash(row.prevHash, canonicalPayload(row));
    if (row.entryHash !== expectedHash) {
      return {
        valid: false,
        totalChecked: checked,
        brokenAtId: row.id,
        reason: `entry_hash tampered at log #${row.id}`,
        lastHash: expectedPrev,
      };
    }
    expectedPrev = row.entryHash;
  }

  return {
    valid: true,
    totalChecked: checked,
    brokenAtId: null,
    reason: null,
    lastHash: expectedPrev,
  };
}
