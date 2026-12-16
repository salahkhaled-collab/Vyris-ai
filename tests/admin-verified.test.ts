import assert from "node:assert/strict";
process.env.ADMIN_EMAILS = "owner@vyris.app";
const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const jwt = (claims: object) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

(async () => {
  const { prisma } = require("@/lib/prisma");
  let row: any = null;
  Object.defineProperty(prisma, "user", { configurable: true, value: { findUnique: async () => row } });
  const A = require("@/lib/admin");

  await check("password sign-up with an admin email is not admin", async () => {
    row = { email: "owner@vyris.app", emailVerified: null, accounts: [] };
    assert.equal(await A.isAdminUser("u"), false);
  });
  await check("a Google account whose verified email matches makes it admin", async () => {
    row = { email: "Owner@Vyris.app", emailVerified: null, accounts: [{ provider: "google", id_token: jwt({ email: "owner@vyris.app", email_verified: true }) }] };
    assert.equal(await A.isAdminUser("u"), true);
  });
  await check("a linked Google account with another email does not count", async () => {
    row = { email: "owner@vyris.app", emailVerified: null, accounts: [{ provider: "google", id_token: jwt({ email: "attacker@gmail.com", email_verified: true }) }] };
    assert.equal(await A.isAdminUser("u"), false);
  });
  await check("Google email not verified, or a broken token, does not count", async () => {
    row = { email: "owner@vyris.app", emailVerified: null, accounts: [{ provider: "google", id_token: jwt({ email: "owner@vyris.app", email_verified: false }) }, { provider: "google", id_token: "garbage" }] };
    assert.equal(await A.isAdminUser("u"), false);
  });
  await check("emailVerified set counts; a verified non-admin email is still not admin", async () => {
    row = { email: "owner@vyris.app", emailVerified: new Date(), accounts: [] };
    assert.equal(await A.isAdminUser("u"), true);
    row = { email: "someone@else.com", emailVerified: new Date(), accounts: [] };
    assert.equal(await A.isAdminUser("u"), false);
    row = null;
    assert.equal(await A.isAdminUser("u"), false);
    assert.equal(await A.isAdminUser(undefined), false);
  });
  console.log(results.join("\n")); console.log(fails ? `admin-verified-test: ${fails} FAILED` : "admin-verified-test: all passed"); process.exit(fails ? 1 : 0);
})();
