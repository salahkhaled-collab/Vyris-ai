// Outlook is connect-only: Microsoft can be linked to the Vyris account you're
// signed in to, but never used to sign up or sign in (its email claim isn't
// verified and its casing can differ, which would create duplicate users), and
// reconnecting never touches another user's tokens.
import assert from "node:assert/strict";
process.env.AZURE_AD_CLIENT_ID = "test-client";
process.env.AZURE_AD_CLIENT_SECRET = "test-secret";
let current: any = null;
const naPath = require.resolve("next-auth");
require.cache[naPath] = { id: naPath, filename: naPath, loaded: true, exports: { getServerSession: async () => current } } as unknown as NodeModule;
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

let linkedTo: string | null = null;
let lastUpdate: any = null;
D("account", {
  findUnique: async () => (linkedTo ? { userId: linkedTo } : null),
  findFirst: async () => null,
  updateMany: async (a: any) => { lastUpdate = a.where; return { count: 0 }; },
});

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const ms = { provider: "azure-ad", providerAccountId: "ms-1", access_token: "a", type: "oauth" };

(async () => {
  console.error = () => {};
  const { authOptions } = require("@/lib/auth-options");
  const signIn = authOptions.callbacks.signIn;

  await check("signed out: Microsoft can't sign up or sign in", async () => {
    current = null; linkedTo = null;
    assert.equal(await signIn({ user: { email: "Salah@Acme.com" }, account: ms }), "/login?error=OutlookConnectOnly");
    linkedTo = "u1";
    assert.equal(await signIn({ user: { id: "u1" }, account: ms }), "/login?error=OutlookConnectOnly", "even an already-linked one");
  });

  await check("signed in: connecting a new Outlook account is allowed", async () => {
    current = { user: { id: "u1" } }; linkedTo = null;
    assert.equal(await signIn({ user: { id: "u1" }, account: ms }), true);
  });

  await check("an Outlook account linked to someone else is refused, their tokens untouched", async () => {
    current = { user: { id: "u2" } }; linkedTo = "u1"; lastUpdate = null;
    assert.equal(await signIn({ user: { id: "u1" }, account: ms }), "/inbox?error=OutlookInUse");
    assert.equal(lastUpdate, null);
  });

  await check("reconnecting your own Outlook only writes your own row", async () => {
    current = { user: { id: "u1" } }; linkedTo = "u1"; lastUpdate = null;
    assert.equal(await signIn({ user: { id: "u1" }, account: ms }), true);
    assert.deepEqual(lastUpdate, { provider: "azure-ad", providerAccountId: "ms-1", userId: "u1" });
  });

  await check("Google sign-in is not affected", async () => {
    current = null;
    assert.equal(await signIn({ user: {}, account: { provider: "google", providerAccountId: "g", type: "oauth" } }), true);
  });

  console.log(results.join("\n")); console.log(fails ? `outlook-connect-only-test: ${fails} FAILED` : "outlook-connect-only-test: all passed"); process.exit(fails ? 1 : 0);
})();
