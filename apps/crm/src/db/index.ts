import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { extractPageFieldEntries } from "@crnweb/sdk";
import { cmsConfig } from "@cms-config";

const BOOTSTRAP_SQL = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_preset TEXT NOT NULL DEFAULT 'viewer',
  permissions_json TEXT NOT NULL DEFAULT '{}',
  totp_secret_enc TEXT,
  totp_enabled INTEGER NOT NULL DEFAULT 0,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recovery_codes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON recovery_codes(user_id);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  mfa_verified INTEGER NOT NULL DEFAULT 0,
  ip_address TEXT,
  user_agent TEXT,
  device_label TEXT,
  expires_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS invites (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  role_preset TEXT NOT NULL DEFAULT 'editor',
  permissions_json TEXT NOT NULL DEFAULT '{}',
  invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS content_fields (
  key TEXT PRIMARY KEY,
  draft_value TEXT NOT NULL DEFAULT '',
  published_value TEXT NOT NULL DEFAULT '',
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS collection_items (
  id TEXT PRIMARY KEY,
  collection_slug TEXT NOT NULL,
  slug TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',
  draft_data_json TEXT NOT NULL DEFAULT '{}',
  published_data_json TEXT,
  updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_collection_slug_unique ON collection_items(collection_slug, slug);
CREATE INDEX IF NOT EXISTS idx_collection_order ON collection_items(collection_slug, sort_order);

CREATE TABLE IF NOT EXISTS media_assets (
  id TEXT PRIMARY KEY,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  variants_json TEXT NOT NULL DEFAULT '{}',
  alt_text TEXT NOT NULL DEFAULT '',
  sha256 TEXT NOT NULL,
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS publish_snapshots (
  id TEXT PRIMARY KEY,
  version_number INTEGER NOT NULL UNIQUE,
  snapshot_json TEXT NOT NULL,
  diff_summary_json TEXT NOT NULL DEFAULT '{}',
  published_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  published_at INTEGER NOT NULL,
  revalidate_status TEXT NOT NULL DEFAULT 'pending',
  revalidate_note TEXT
);

CREATE TABLE IF NOT EXISTS analytics_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  path TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  meta_json TEXT NOT NULL DEFAULT '{}',
  referrer TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  device_type TEXT NOT NULL DEFAULT 'desktop',
  browser TEXT NOT NULL DEFAULT '',
  os TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_type_target_time ON analytics_events(event_type, target, created_at);
CREATE INDEX IF NOT EXISTS idx_events_session_time ON analytics_events(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_events_created_at ON analytics_events(created_at);
CREATE INDEX IF NOT EXISTS idx_events_created_type ON analytics_events(created_at, event_type);

CREATE TABLE IF NOT EXISTS funnels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  steps_json TEXT NOT NULL DEFAULT '[]',
  window_hours INTEGER NOT NULL DEFAULT 24,
  is_primary INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ga4_config (
  id INTEGER PRIMARY KEY,
  property_id TEXT NOT NULL DEFAULT '',
  measurement_id TEXT NOT NULL DEFAULT '',
  service_account_enc TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  cache_ttl_minutes INTEGER NOT NULL DEFAULT 30,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ga4_cache (
  cache_key TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS leads (
  id TEXT PRIMARY KEY,
  form_slug TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  data_json TEXT NOT NULL DEFAULT '{}',
  session_id TEXT,
  source_path TEXT NOT NULL DEFAULT '',
  utm_source TEXT NOT NULL DEFAULT '',
  utm_medium TEXT NOT NULL DEFAULT '',
  utm_campaign TEXT NOT NULL DEFAULT '',
  assigned_to TEXT REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_leads_status_time ON leads(status, created_at);
CREATE INDEX IF NOT EXISTS idx_leads_form_slug ON leads(form_slug);

CREATE TABLE IF NOT EXISTS security_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  timestamp INTEGER NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  category TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id TEXT,
  actor_email TEXT,
  ip_address TEXT,
  user_agent TEXT,
  resource_type TEXT,
  resource_id TEXT,
  before_json TEXT,
  after_json TEXT,
  metadata_json TEXT,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_security_logs_time ON security_logs(timestamp);
CREATE INDEX IF NOT EXISTS idx_security_logs_category_sev ON security_logs(category, severity);

CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  key_prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes_json TEXT NOT NULL DEFAULT '[]',
  last_used_at INTEGER,
  revoked_at INTEGER,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_channels (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  config_enc TEXT NOT NULL,
  events_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
`;

export interface DbContext {
  sqlite: Database.Database;
}

const globalForDb = globalThis as unknown as {
  __crnwebDb?: DbContext;
};

export function createDbContext(dbPath?: string): DbContext {
  const resolvedPath =
    dbPath ?? process.env.DATABASE_PATH ?? path.join(process.cwd(), "data", "crm.sqlite");

  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const sqlite = new Database(resolvedPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  sqlite.pragma("cache_size = -16000");

  sqlite.exec(BOOTSTRAP_SQL);
  syncDefaultFields(sqlite);

  return { sqlite };
}

/**
 * Ensures every field declared in `cms.config.ts` exists in `content_fields`
 * as published with its default value, so fresh clones start with 0 false drafts.
 */
function syncDefaultFields(sqlite: Database.Database): void {
  const entries = extractPageFieldEntries(cmsConfig);
  const now = Date.now();
  const stmt = sqlite.prepare(`
    INSERT OR IGNORE INTO content_fields (key, draft_value, published_value, updated_at)
    VALUES (?, ?, ?, ?)
  `);

  const tx = sqlite.transaction(() => {
    for (const entry of entries) {
      stmt.run(entry.key, entry.defaultValue, entry.defaultValue, now);
    }
  });
  tx();
}

export function getDb(): DbContext {
  if (!globalForDb.__crnwebDb) {
    globalForDb.__crnwebDb = createDbContext();
  }
  return globalForDb.__crnwebDb;
}

/**
 * Replaces the active SQLite singleton for isolated unit/integration tests.
 */
export function setDbForTests(ctx: DbContext | undefined): void {
  globalForDb.__crnwebDb = ctx;
}

const RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000;
let lastAnalyticsPrune = 0;

/**
 * Throttled retention pruning for analytics_events (default 365 days, configurable
 * via ANALYTICS_RETENTION_DAYS) and expired ga4_cache rows so SQLite stays compact.
 */
export function maybePruneAnalyticsRetention(sqlite: Database.Database): void {
  const now = Date.now();
  if (now - lastAnalyticsPrune < RETENTION_INTERVAL_MS) return;
  lastAnalyticsPrune = now;

  const days = Math.max(
    30,
    Math.min(1825, Number.parseInt(process.env.ANALYTICS_RETENTION_DAYS ?? "365", 10) || 365),
  );
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  try {
    sqlite.prepare(`DELETE FROM analytics_events WHERE created_at < ?`).run(cutoff);
    sqlite.prepare(`DELETE FROM ga4_cache WHERE expires_at <= ?`).run(now);
  } catch {
    // Non-critical housekeeping
  }
}
