import test from "node:test";
import assert from "node:assert/strict";
import { createDbContext, setDbForTests } from "@/db";
import { hashPassword, verifyPassword } from "@/lib/security/crypto";
import { ROLE_PRESETS } from "@/lib/security/rbac";
import { resetRateLimitStore } from "@/lib/security/rate-limit";
import { GET as healthGet } from "./health/route";
import { POST as ingestPost } from "./ingest/route";
import { POST as formPost } from "./v1/forms/[slug]/route";
import { GET as publishGet, POST as publishPost } from "./admin/publish/route";
import { PATCH as accountsPatch } from "./admin/accounts/route";
import { POST as passwordPost } from "./auth/password/route";

function setupTestEnv() {
  const ctx = createDbContext(":memory:");
  setDbForTests(ctx);
  resetRateLimitStore();

  const prevOrigin = process.env.CLIENT_SITE_ORIGIN;
  const prevAutoLogin = process.env.CRM_DEV_AUTO_LOGIN;
  process.env.CLIENT_SITE_ORIGIN = "https://example.com";
  process.env.CRM_DEV_AUTO_LOGIN = "true";

  const now = Date.now();
  ctx.sqlite
    .prepare(
      `INSERT INTO users (
        id, email, name, password_hash, role_preset, permissions_json,
        totp_secret_enc, totp_enabled, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'admin', ?, 'enc_admin', 1, 1, ?, ?)`,
    )
    .run(
      "usr_admin",
      "admin@example.com",
      "Demo Admin",
      hashPassword("InitialPass2026!"),
      JSON.stringify(ROLE_PRESETS.admin),
      now,
      now,
    );

  ctx.sqlite
    .prepare(
      `INSERT INTO users (
        id, email, name, password_hash, role_preset, permissions_json,
        totp_secret_enc, totp_enabled, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'editor', ?, 'enc_editor', 1, 1, ?, ?)`,
    )
    .run(
      "usr_editor",
      "editor@example.com",
      "Content Editor",
      hashPassword("EditorPass2026!"),
      JSON.stringify(ROLE_PRESETS.editor),
      now + 1000,
      now + 1000,
    );

  return {
    sqlite: ctx.sqlite,
    cleanup() {
      ctx.sqlite.close();
      setDbForTests(undefined);
      if (prevOrigin === undefined) delete process.env.CLIENT_SITE_ORIGIN;
      else process.env.CLIENT_SITE_ORIGIN = prevOrigin;
      if (prevAutoLogin === undefined) delete process.env.CRM_DEV_AUTO_LOGIN;
      else process.env.CRM_DEV_AUTO_LOGIN = prevAutoLogin;
    },
  };
}

test("GET /api/health returns ok with sqlite-wal engine", async () => {
  const env = setupTestEnv();
  try {
    const res = healthGet();
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string; engine: string };
    assert.equal(body.status, "ok");
    assert.equal(body.engine, "sqlite-wal");
  } finally {
    env.cleanup();
  }
});

test("POST /api/ingest + POST /api/v1/forms/quote stitch customer journey and block bots/bad origins", async () => {
  const env = setupTestEnv();
  try {
    // 1. Disallowed origin is rejected on both ingest and form submission
    const badIngest = await ingestPost(
      new Request("https://crm.example.com/api/ingest", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "user-agent": "Mozilla/5.0 Chrome/130.0 Windows",
          "content-type": "text/plain;charset=UTF-8",
        },
        body: JSON.stringify({ eventType: "pageview", path: "/" }),
      }),
    );
    assert.equal(badIngest.status, 403);

    const badForm = await formPost(
      new Request("https://crm.example.com/api/v1/forms/quote", {
        method: "POST",
        headers: {
          origin: "https://evil.example",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Mallory", email: "m@evil.example" }),
      }),
      { params: Promise.resolve({ slug: "quote" }) },
    );
    assert.equal(badForm.status, 403);

    // 2. Valid text/plain sendBeacon batch from allowed origin
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0 Safari/537.36";
    const okIngest = await ingestPost(
      new Request("https://crm.example.com/api/ingest", {
        method: "POST",
        headers: {
          origin: "https://example.com",
          "user-agent": ua,
          "content-type": "text/plain;charset=UTF-8",
        },
        body: JSON.stringify({
          events: [
            { eventType: "pageview", path: "/" },
            { eventType: "click", path: "/", target: "cta_request_quote" },
          ],
        }),
      }),
    );
    assert.equal(okIngest.status, 200);
    const ingestJson = (await okIngest.json()) as { ok: boolean; count: number };
    assert.equal(ingestJson.count, 2);

    // 3. Honeypot spam submission silently returns 200 without saving a lead
    const spamRes = await formPost(
      new Request("https://crm.example.com/api/v1/forms/quote", {
        method: "POST",
        headers: {
          origin: "https://example.com",
          "user-agent": ua,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Spam Bot",
          email: "bot@spam.example",
          _hp: "http://spam-link.example",
        }),
      }),
      { params: Promise.resolve({ slug: "quote" }) },
    );
    assert.equal(spamRes.status, 200);
    const leadsAfterSpam = env.sqlite.prepare(`SELECT COUNT(*) AS c FROM leads`).get() as {
      c: number;
    };
    assert.equal(leadsAfterSpam.c, 0);

    // 4. Valid quote submission whitelists declared fields and stitches to same session_id
    const okForm = await formPost(
      new Request("https://crm.example.com/api/v1/forms/quote", {
        method: "POST",
        headers: {
          origin: "https://example.com",
          "user-agent": ua,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Claire Bennett",
          email: "claire@northstar.example",
          company: "Northstar Clinic",
          budget: "$5,000+",
          details: "Need a fast Next.js rebuild.",
          unexpectedField: "should_be_dropped",
          _path: "/contact",
          _utmSource: "google",
        }),
      }),
      { params: Promise.resolve({ slug: "quote" }) },
    );
    assert.equal(okForm.status, 201);
    const formJson = (await okForm.json()) as { ok: boolean; id: string };
    assert.ok(formJson.id.startsWith("lead_"));

    const savedLead = env.sqlite
      .prepare(`SELECT session_id, data_json, source_path, utm_source FROM leads WHERE id = ?`)
      .get(formJson.id) as {
      session_id: string;
      data_json: string;
      source_path: string;
      utm_source: string;
    };
    const parsedData = JSON.parse(savedLead.data_json) as Record<string, string>;
    assert.equal(parsedData.name, "Claire Bennett");
    assert.equal("unexpectedField" in parsedData, false);
    assert.equal(savedLead.source_path, "/contact");
    assert.equal(savedLead.utm_source, "google");

    // Verify all 3 analytics events (pageview, click, form_submit) share the exact same session_id
    const events = env.sqlite
      .prepare(`SELECT event_type FROM analytics_events WHERE session_id = ? ORDER BY id ASC`)
      .all(savedLead.session_id) as Array<{ event_type: string }>;
    assert.deepEqual(
      events.map((e) => e.event_type),
      ["pageview", "click", "form_submit"],
    );

    // 5. Unknown form slug returns 404
    const missingForm = await formPost(
      new Request("https://crm.example.com/api/v1/forms/unknown", {
        method: "POST",
        headers: {
          origin: "https://example.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Test" }),
      }),
      { params: Promise.resolve({ slug: "unknown" }) },
    );
    assert.equal(missingForm.status, 404);
  } finally {
    env.cleanup();
  }
});

test("POST /api/admin/publish enforces CSRF and publishes + rolls back snapshots atomically", async () => {
  const env = setupTestEnv();
  try {
    env.sqlite
      .prepare(`UPDATE content_fields SET draft_value = ? WHERE key = 'home.heroHeadline'`)
      .run("Published Headline v1");

    // Missing origin fails CSRF with 403
    const csrfFail = await publishPost(
      new Request("https://crm.example.com/api/admin/publish", {
        method: "POST",
        headers: { host: "crm.example.com", "content-type": "application/json" },
        body: JSON.stringify({ action: "publish" }),
      }),
    );
    assert.equal(csrfFail.status, 403);

    const sameOriginHeaders = {
      host: "crm.example.com",
      origin: "https://crm.example.com",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    };

    // Publish v1
    const pub1 = await publishPost(
      new Request("https://crm.example.com/api/admin/publish", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ action: "publish" }),
      }),
    );
    assert.equal(pub1.status, 200);
    const pub1Json = (await pub1.json()) as { ok: boolean; versionNumber: number };
    assert.equal(pub1Json.versionNumber, 1);

    // Edit & publish v2
    env.sqlite
      .prepare(`UPDATE content_fields SET draft_value = ? WHERE key = 'home.heroHeadline'`)
      .run("Published Headline v2");
    const pub2 = await publishPost(
      new Request("https://crm.example.com/api/admin/publish", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ action: "publish" }),
      }),
    );
    assert.equal(pub2.status, 200);
    assert.equal(((await pub2.json()) as { versionNumber: number }).versionNumber, 2);

    // Rollback to v1 creates v3 with v1 value
    const rb = await publishPost(
      new Request("https://crm.example.com/api/admin/publish", {
        method: "POST",
        headers: sameOriginHeaders,
        body: JSON.stringify({ action: "rollback", versionNumber: 1 }),
      }),
    );
    assert.equal(rb.status, 200);
    assert.equal(((await rb.json()) as { versionNumber: number }).versionNumber, 3);

    const statusRes = await publishGet(
      new Request("https://crm.example.com/api/admin/publish", { method: "GET" }),
    );
    assert.equal(statusRes.status, 200);
    const statusJson = (await statusRes.json()) as {
      pending: unknown[];
      snapshots: Array<{ versionNumber: number }>;
    };
    assert.equal(statusJson.pending.length, 0);
    assert.equal(statusJson.snapshots[0]?.versionNumber, 3);
  } finally {
    env.cleanup();
  }
});

test("PATCH /api/admin/accounts resetTotp clears target 2FA + sessions and blocks self-reset", async () => {
  const env = setupTestEnv();
  try {
    const now = Date.now();
    env.sqlite
      .prepare(
        `INSERT INTO recovery_codes (id, user_id, code_hash, created_at) VALUES ('rc1', 'usr_editor', 'hash1', ?)`,
      )
      .run(now);
    env.sqlite
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, mfa_verified, expires_at, last_seen_at, created_at)
         VALUES ('sess_ed_1', 'usr_editor', 'tok_ed_1', 1, ?, ?, ?)`,
      )
      .run(now + 60_000, now, now);

    const headers = {
      host: "crm.example.com",
      origin: "https://crm.example.com",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    };

    // Self-reset must be rejected
    const selfRes = await accountsPatch(
      new Request("https://crm.example.com/api/admin/accounts", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ userId: "usr_admin", resetTotp: true }),
      }),
    );
    assert.equal(selfRes.status, 400);

    // Resetting teammate's 2FA clears secret, recovery codes, and active sessions
    const okRes = await accountsPatch(
      new Request("https://crm.example.com/api/admin/accounts", {
        method: "PATCH",
        headers,
        body: JSON.stringify({ userId: "usr_editor", resetTotp: true }),
      }),
    );
    assert.equal(okRes.status, 200);

    const editor = env.sqlite
      .prepare(`SELECT totp_enabled, totp_secret_enc FROM users WHERE id = 'usr_editor'`)
      .get() as { totp_enabled: number; totp_secret_enc: string | null };
    assert.equal(editor.totp_enabled, 0);
    assert.equal(editor.totp_secret_enc, null);

    const rcCount = env.sqlite
      .prepare(`SELECT COUNT(*) AS c FROM recovery_codes WHERE user_id = 'usr_editor'`)
      .get() as { c: number };
    assert.equal(rcCount.c, 0);

    const activeSess = env.sqlite
      .prepare(
        `SELECT COUNT(*) AS c FROM sessions WHERE user_id = 'usr_editor' AND revoked_at IS NULL`,
      )
      .get() as { c: number };
    assert.equal(activeSess.c, 0);
  } finally {
    env.cleanup();
  }
});

test("POST /api/auth/password validates current password, updates hash, and revokes other sessions", async () => {
  const env = setupTestEnv();
  try {
    const now = Date.now();
    env.sqlite
      .prepare(
        `INSERT INTO sessions (id, user_id, token_hash, mfa_verified, expires_at, last_seen_at, created_at)
         VALUES ('sess_other', 'usr_admin', 'tok_other', 1, ?, ?, ?)`,
      )
      .run(now + 60_000, now, now);

    const headers = {
      host: "crm.example.com",
      origin: "https://crm.example.com",
      "sec-fetch-site": "same-origin",
      "content-type": "application/json",
    };

    // Wrong current password rejected
    const wrongRes = await passwordPost(
      new Request("https://crm.example.com/api/auth/password", {
        method: "POST",
        headers,
        body: JSON.stringify({
          currentPassword: "WrongPassword99!",
          newPassword: "UpdatedStrongPass2026!",
        }),
      }),
    );
    assert.equal(wrongRes.status, 400);

    // Valid password change updates hash and revokes other sessions
    const okRes = await passwordPost(
      new Request("https://crm.example.com/api/auth/password", {
        method: "POST",
        headers,
        body: JSON.stringify({
          currentPassword: "InitialPass2026!",
          newPassword: "UpdatedStrongPass2026!",
        }),
      }),
    );
    assert.equal(okRes.status, 200);

    const admin = env.sqlite
      .prepare(`SELECT password_hash FROM users WHERE id = 'usr_admin'`)
      .get() as { password_hash: string };
    assert.equal(verifyPassword("UpdatedStrongPass2026!", admin.password_hash), true);
    assert.equal(verifyPassword("InitialPass2026!", admin.password_hash), false);

    const otherSess = env.sqlite
      .prepare(`SELECT revoked_at FROM sessions WHERE id = 'sess_other'`)
      .get() as { revoked_at: number | null };
    assert.ok(otherSess.revoked_at !== null);
  } finally {
    env.cleanup();
  }
});
