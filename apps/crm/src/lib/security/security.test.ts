import test from "node:test";
import assert from "node:assert/strict";
import { createDbContext } from "@/db";
import {
  burnPasswordVerifyTime,
  decryptSecret,
  encryptSecret,
  getCookielessSessionSecret,
  hashPassword,
  verifyPassword,
} from "./crypto";
import { verifySecurityLogChain, writeSecurityLog } from "./audit";
import { countActiveUserManagers, ROLE_PRESETS } from "./rbac";
import { verifySameOriginCsrf } from "./csrf";
import { csvCell } from "./csv";
import {
  isSafeOutboundWebhookUrl,
  isValidDiscordWebhookUrl,
  isValidTelegramChatId,
  isValidTelegramToken,
} from "./url-guard";
import {
  buildPublicCorsHeaders,
  isOriginAllowedForPublicPost,
  parseIntParam,
  readJsonWithLimit,
} from "./cors";
import { checkRateLimit, getClientIp, resetRateLimitStore } from "./rate-limit";
import { consumeTotpCodeOnce, resetTotpReplayGuard } from "./auth";

test("scrypt password hashing verifies correct password and rejects wrong password", () => {
  const hash = hashPassword("StrongPass!2026");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(verifyPassword("StrongPass!2026", hash), true);
  assert.equal(verifyPassword("WrongPass!2026", hash), false);
});

test("AES-256-GCM secret encryption round-trips cleanly and detects tampering", () => {
  const enc = encryptSecret("JBSWY3DPEHPK3PXP");
  assert.ok(enc.startsWith("v1:"));
  assert.equal(decryptSecret(enc), "JBSWY3DPEHPK3PXP");
  assert.throws(() => decryptSecret(`${enc.slice(0, -2)}00`));
});

test("Security logs SHA-256 hash chain verifies clean log and flags DB tampering", () => {
  const { sqlite } = createDbContext(":memory:");

  writeSecurityLog(
    {
      category: "auth",
      action: "auth.login.success",
      actorEmail: "admin@example.com",
      metadata: { password: "should-be-redacted", device: "Chrome" },
    },
    sqlite,
  );
  writeSecurityLog(
    {
      severity: "warning",
      category: "rbac",
      action: "rbac.role.changed",
      actorEmail: "admin@example.com",
      before: { role: "viewer" },
      after: { role: "editor" },
    },
    sqlite,
  );

  // Confirm password redaction worked
  const firstRow = sqlite.prepare(`SELECT metadata_json FROM security_logs WHERE id = 1`).get() as {
    metadata_json: string;
  };
  assert.ok(firstRow.metadata_json.includes("[REDACTED]"));
  assert.ok(!firstRow.metadata_json.includes("should-be-redacted"));

  // Chain valid before tamper
  const ok = verifySecurityLogChain(sqlite);
  assert.equal(ok.valid, true);
  assert.equal(ok.totalChecked, 2);

  // Simulate attacker editing SQLite row directly
  sqlite.prepare(`UPDATE security_logs SET action = 'auth.login.fake' WHERE id = 1`).run();

  const broken = verifySecurityLogChain(sqlite);
  assert.equal(broken.valid, false);
  assert.equal(broken.brokenAtId, 1);

  sqlite.close();
});

test("RBAC counts active user managers accurately to prevent self-lockout", () => {
  const { sqlite } = createDbContext(":memory:");
  const now = Date.now();
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, role_preset, permissions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "u1",
      "admin@example.com",
      "Admin",
      "hash",
      "admin",
      JSON.stringify(ROLE_PRESETS.admin),
      now,
      now,
    );
  sqlite
    .prepare(
      `INSERT INTO users (id, email, name, password_hash, role_preset, permissions_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      "u2",
      "editor@example.com",
      "Editor",
      "hash",
      "editor",
      JSON.stringify(ROLE_PRESETS.editor),
      now,
      now,
    );

  assert.equal(countActiveUserManagers(sqlite), 1);
  sqlite.close();
});

test("CSRF guard rejects missing origin, cross-site, and subdomain requests, allows same-origin", () => {
  const missing = new Request("https://crm.example.com/api/admin/leads", {
    method: "POST",
    headers: { host: "crm.example.com" },
  });
  assert.equal(verifySameOriginCsrf(missing)?.status, 403);

  const crossSite = new Request("https://crm.example.com/api/admin/leads", {
    method: "POST",
    headers: {
      host: "crm.example.com",
      origin: "https://evil.example",
      "sec-fetch-site": "cross-site",
    },
  });
  assert.equal(verifySameOriginCsrf(crossSite)?.status, 403);

  const subdomain = new Request("https://crm.example.com/api/admin/leads", {
    method: "POST",
    headers: {
      host: "crm.example.com",
      origin: "https://sub.example.com",
      "sec-fetch-site": "same-site",
    },
  });
  assert.equal(verifySameOriginCsrf(subdomain)?.status, 403);

  const valid = new Request("https://crm.example.com/api/admin/leads", {
    method: "POST",
    headers: {
      host: "crm.example.com",
      origin: "https://crm.example.com",
      "sec-fetch-site": "same-origin",
    },
  });
  assert.equal(verifySameOriginCsrf(valid), null);
});

test("SSRF URL guards allow official webhook endpoints and block metadata/loopback targets", () => {
  assert.equal(
    isValidDiscordWebhookUrl(
      "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-",
    ),
    true,
  );
  assert.equal(isValidDiscordWebhookUrl("http://169.254.169.254/latest/meta-data/"), false);
  assert.equal(isValidDiscordWebhookUrl("https://evil.com/api/webhooks/1/2"), false);

  assert.equal(isValidTelegramToken("123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567"), true);
  assert.equal(isValidTelegramToken("123/../../admin"), false);
  assert.equal(isValidTelegramChatId("-1001234567890"), true);
  assert.equal(isValidTelegramChatId("abc;drop"), false);

  assert.equal(isSafeOutboundWebhookUrl("https://example.com/api/revalidate", false), true);
  assert.equal(isSafeOutboundWebhookUrl("http://example.com/api/revalidate", false), false);
  assert.equal(isSafeOutboundWebhookUrl("https://169.254.169.254/latest/meta-data/", false), false);
  assert.equal(isSafeOutboundWebhookUrl("http://127.0.0.1:3001/api/revalidate", false), false);
  assert.equal(isSafeOutboundWebhookUrl("http://localhost:3001/api/revalidate", true), true);
});

test("CSV cell sanitizer neutralizes spreadsheet formula injection and escapes quotes/commas", () => {
  assert.equal(csvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.equal(csvCell("+1+1"), "'+1+1");
  assert.equal(csvCell("-2+3"), "'-2+3");
  assert.equal(csvCell("@SUM(A1:A2)"), "'@SUM(A1:A2)");
  assert.equal(csvCell('hello, "world"'), '"hello, ""world"""');
  assert.equal(csvCell("normal text"), "normal text");
});

test("CORS helper blocks arbitrary origins, readJsonWithLimit caps size, parseIntParam avoids NaN", async () => {
  const prevOrigin = process.env.CLIENT_SITE_ORIGIN;
  process.env.CLIENT_SITE_ORIGIN = "https://example.com";

  const okReq = new Request("https://crm.example.com/api/ingest", {
    method: "POST",
    headers: { origin: "https://example.com" },
  });
  const badReq = new Request("https://crm.example.com/api/ingest", {
    method: "POST",
    headers: { origin: "https://attacker.evil" },
  });
  assert.equal(isOriginAllowedForPublicPost(okReq), true);
  assert.equal(isOriginAllowedForPublicPost(badReq), false);
  assert.equal(buildPublicCorsHeaders(okReq)["Access-Control-Allow-Origin"], "https://example.com");
  assert.equal(buildPublicCorsHeaders(badReq)["Access-Control-Allow-Origin"], undefined);

  if (prevOrigin === undefined) delete process.env.CLIENT_SITE_ORIGIN;
  else process.env.CLIENT_SITE_ORIGIN = prevOrigin;

  const bigReq = new Request("https://crm.example.com/api/ingest", {
    method: "POST",
    body: JSON.stringify({ payload: "x".repeat(500) }),
  });
  const limited = await readJsonWithLimit(bigReq, 128);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.status, 413);

  assert.equal(parseIntParam("abc", 30, 1, 365), 30);
  assert.equal(parseIntParam("999", 30, 1, 365), 365);
  assert.equal(parseIntParam("-5", 30, 1, 365), 1);
});

test("Rate limiter respects TRUST_PROXY and TOTP replay guard blocks duplicate codes", () => {
  const prevTrust = process.env.TRUST_PROXY;
  delete process.env.TRUST_PROXY;
  const spoofedHeaders = new Headers({ "x-forwarded-for": "1.2.3.4, 5.6.7.8" });
  assert.equal(getClientIp(spoofedHeaders), "127.0.0.1");

  process.env.TRUST_PROXY = "true";
  assert.equal(getClientIp(spoofedHeaders), "5.6.7.8");

  if (prevTrust === undefined) delete process.env.TRUST_PROXY;
  else process.env.TRUST_PROXY = prevTrust;

  resetRateLimitStore();
  assert.equal(checkRateLimit({ key: "test:rl", limit: 2, windowMs: 60_000 }).allowed, true);
  assert.equal(checkRateLimit({ key: "test:rl", limit: 2, windowMs: 60_000 }).allowed, true);
  const blocked = checkRateLimit({ key: "test:rl", limit: 2, windowMs: 60_000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  resetTotpReplayGuard();
  assert.equal(consumeTotpCodeOnce("usr_1", "123456"), true);
  assert.equal(consumeTotpCodeOnce("usr_1", "123456"), false);
  assert.equal(consumeTotpCodeOnce("usr_2", "123456"), true);

  burnPasswordVerifyTime("any-password");
  assert.ok(getCookielessSessionSecret().length >= 32);
});
