// A Google token that Google rejects: refresh once and retry; if still
// rejected, mark the connection broken (so the app shows Connect and daily jobs
// skip the user) and say so. No network: Prisma and fetch are stubbed.
import assert from "node:assert/strict";
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

const FULL = "openid email profile https://www.googleapis.com/auth/gmail.readonly";
let account: any;
const reset = () => {
  account = { id: "acc1", userId: "u1", provider: "google", scope: FULL, access_token: "old", refresh_token: "r1", expires_at: Math.floor(Date.now() / 1000) + 3600 };
};
D("account", {
  findFirst: async () => account,
  update: async (a: any) => { Object.assign(account, a.data); return account; },
  updateMany: async (a: any) => { if (account) Object.assign(account, a.data); return { count: account ? 1 : 0 }; },
});

let refreshResult: { ok: boolean; body: any } = { ok: true, body: { access_token: "new", expires_in: 3600 } };
(globalThis as any).fetch = async () => ({ ok: refreshResult.ok, json: async () => refreshResult.body });

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const rejected = () => Object.assign(new Error("Could not reach Gmail."), { status: 401 });

(async () => {
  console.error = () => {};
  const { withGoogleToken, GoogleReconnectNeeded, googleConnectMessage } = require("@/lib/google-token");
  const { BASE_GOOGLE_SCOPES } = require("@/lib/google-scopes");

  await check("a rejected token is refreshed once and the call retried", async () => {
    reset(); refreshResult = { ok: true, body: { access_token: "new", expires_in: 3600 } };
    const seen: string[] = [];
    const r = await withGoogleToken("u1", "gmail", async (t: string) => { seen.push(t); if (t === "old") throw rejected(); return "inbox"; });
    assert.deepEqual(r, { value: "inbox" });
    assert.deepEqual(seen, ["old", "new"]);
    assert.equal(account.scope, FULL, "a working connection is left alone");
  });

  await check("still rejected after refresh: connection marked broken, reconnect asked", async () => {
    reset(); refreshResult = { ok: true, body: { access_token: "new", expires_in: 3600 } };
    await assert.rejects(withGoogleToken("u1", "gmail", async () => { throw rejected(); }), (e: unknown) => e instanceof GoogleReconnectNeeded);
    assert.equal(account.scope, BASE_GOOGLE_SCOPES.join(" "), "Gmail scope forgotten, so screens show Connect");
    assert.equal(account.access_token, null);
  });

  await check("refresh refused by Google (revoked): reconnect asked, scopes cleared", async () => {
    reset(); refreshResult = { ok: false, body: { error: "invalid_grant" } };
    await assert.rejects(withGoogleToken("u1", "gmail", async () => { throw rejected(); }), (e: unknown) => e instanceof GoogleReconnectNeeded);
    assert.equal(account.scope, BASE_GOOGLE_SCOPES.join(" "));
  });

  await check("next time, a broken connection reads as 'not connected' without calling Gmail", async () => {
    let called = false;
    const r = await withGoogleToken("u1", "gmail", async () => { called = true; return 1; });
    assert.deepEqual(r, { error: "missing_scope" });
    assert.equal(called, false);
  });

  await check("no Google account: error, no call", async () => {
    account = null;
    const r = await withGoogleToken("u1", "gmail", async () => 1);
    assert.deepEqual(r, { error: "no_account" });
  });

  await check("other failures are not mistaken for a dead connection", async () => {
    reset();
    await assert.rejects(withGoogleToken("u1", "gmail", async () => { throw Object.assign(new Error("boom"), { status: 500 }); }), /boom/);
    assert.equal(account.scope, FULL);
  });

  await check("messages", () => {
    assert.match(googleConnectMessage("reconnect", "see your inbox"), /stopped working/);
    assert.match(googleConnectMessage("refresh_failed", "see your inbox"), /stopped working/);
    assert.equal(googleConnectMessage("missing_scope", "see your inbox"), "Connect Gmail to see your inbox.");
  });

  console.log(results.join("\n")); console.log(fails ? `google-reconnect-test: ${fails} FAILED` : "google-reconnect-test: all passed"); process.exit(fails ? 1 : 0);
})();
