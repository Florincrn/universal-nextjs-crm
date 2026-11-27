import crypto from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { readCmsText, verifyRevalidateSignature, type SnapshotResponse } from "./next.js";

test("verifyRevalidateSignature accepts valid HMAC and rejects tampered body or wrong secret", () => {
  const secret = "super-secret-revalidate-key";
  const body = JSON.stringify({ event: "cms.published", version: 4 });
  const sig = `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;

  assert.equal(verifyRevalidateSignature(body, sig, secret), true);
  assert.equal(verifyRevalidateSignature(`${body} `, sig, secret), false);
  assert.equal(verifyRevalidateSignature(body, sig, "wrong-secret"), false);
  assert.equal(verifyRevalidateSignature(body, null, secret), false);
});

test("readCmsText resolves nested page.field keys and falls back safely", () => {
  const snapshot: SnapshotResponse = {
    version: 2,
    publishedAt: Date.now(),
    brand: { name: "Acme Studio", domain: "example.com", accent: "#1350C6" },
    pages: { home: { heroHeadline: "Live headline" } },
    collections: {},
  };

  assert.equal(readCmsText(snapshot, "home.heroHeadline", "Fallback"), "Live headline");
  assert.equal(readCmsText(snapshot, "home.missing", "Fallback"), "Fallback");
  assert.equal(readCmsText(null, "home.heroHeadline", "Fallback"), "Fallback");
});
