// Outlook (Microsoft Graph): mapping into the shapes the app already uses,
// token refresh and retry, which service a user reads from, and saving a new
// Microsoft account without the field our table doesn't have. No network.
import assert from "node:assert/strict";
process.env.AZURE_AD_CLIENT_ID = "test-client";
process.env.AZURE_AD_CLIENT_SECRET = "test-secret";
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

let accounts: any[] = [];
let created: any = null;
D("account", {
  findFirst: async (a: any) => accounts.find((x) => x.userId === a.where.userId && x.provider === a.where.provider) ?? null,
  findMany: async (a: any) => accounts.filter((x) => x.userId === a.where.userId && a.where.provider.in.includes(x.provider)),
  update: async (a: any) => { const x = accounts.find((y) => y.id === a.where.id); Object.assign(x, a.data); return x; },
  updateMany: async (a: any) => { const hit = accounts.filter((x) => x.userId === a.where.userId && x.provider === a.where.provider); hit.forEach((x) => Object.assign(x, a.data)); return { count: hit.length }; },
  create: async (a: any) => { created = a.data; return a.data; },
});

let refresh: { ok: boolean; body: any } = { ok: true, body: { access_token: "new", expires_in: 3600, refresh_token: "r2" } };
(globalThis as any).fetch = async (url: string) => ({ ok: refresh.ok, status: refresh.ok ? 200 : 400, json: async () => refresh.body, text: async () => "" });

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const MS_SCOPE = "openid profile email offline_access User.Read Mail.Read Calendars.Read";
const outlookAccount = () => ({ id: "ms1", userId: "u1", provider: "azure-ad", scope: MS_SCOPE, access_token: "old", refresh_token: "r1", expires_at: Math.floor(Date.now() / 1000) + 3600 });

(async () => {
  console.error = () => {};
  const M = require("@/lib/microsoft");

  await check("scopes: short names, full URLs, any case", () => {
    assert.equal(M.hasOutlookScope(MS_SCOPE, "mail"), true);
    assert.equal(M.hasOutlookScope("https://graph.microsoft.com/Mail.Read openid", "mail"), true);
    assert.equal(M.hasOutlookScope("openid User.Read", "mail"), false);
    assert.equal(M.hasOutlookScope("", "calendar"), false);
    assert.equal(M.hasOutlookScope(MS_SCOPE, "calendar"), true);
  });

  await check("an Outlook message becomes the same inbox row Gmail gives", () => {
    const row = M.toInboxMessageFromGraph({
      id: "m1", conversationId: "c1", subject: "  Lab report  ", bodyPreview: "Hi", isRead: false,
      receivedDateTime: "2026-12-01T10:00:00Z", from: { emailAddress: { name: "Dr Sara", address: "Sara@Uni.edu" } },
      inferenceClassification: "other",
    });
    assert.deepEqual(row, {
      id: "m1", threadId: "c1", from: "Dr Sara <Sara@Uni.edu>", fromEmail: "sara@uni.edu", subject: "Lab report",
      snippet: "Hi", unread: true, timestamp: "2026-12-01T10:00:00Z", labels: ["CATEGORY_PROMOTIONS"], bulk: false,
    });
    assert.equal(M.toInboxMessageFromGraph({ id: "m2", subject: null }).subject, "(No subject)");
  });

  await check("an Outlook event becomes the Google shape the calendar formats", () => {
    const e = M.toGoogleLikeEvent({
      id: "e1", subject: "Lecture", isAllDay: false, showAs: "busy",
      start: { dateTime: "2026-12-02T09:00:00.0000000" }, end: { dateTime: "2026-12-02T10:30:00.0000000" },
      attendees: [{ emailAddress: { address: "Me@Uni.edu" }, status: { response: "none" } }, { emailAddress: { address: "prof@uni.edu" }, status: { response: "accepted" } }],
      onlineMeeting: { joinUrl: "https://teams.example/join" }, responseStatus: { response: "tentativelyAccepted" },
    }, "me@uni.edu");
    assert.equal(e.start.dateTime, "2026-12-02T09:00:00.0000000Z", "UTC made explicit");
    assert.equal(e.hangoutLink, "https://teams.example/join");
    assert.equal(e.transparency, "opaque");
    assert.deepEqual(e.attendees[0], { email: "me@uni.edu", self: true, responseStatus: "tentative" });
    assert.equal(e.attendees[1].responseStatus, "accepted");
    const allDay = M.toGoogleLikeEvent({ id: "e2", isAllDay: true, start: { dateTime: "2026-12-03T00:00:00" }, end: { dateTime: "2026-12-04T00:00:00" }, showAs: "free" }, null);
    assert.deepEqual(allDay.start, { date: "2026-12-03" });
    assert.equal(allDay.transparency, "transparent");
  });

  await check("a rejected token is refreshed once and retried", async () => {
    accounts = [outlookAccount()]; refresh = { ok: true, body: { access_token: "new", expires_in: 3600, refresh_token: "r2" } };
    const seen: string[] = [];
    const r = await M.withMicrosoftToken("u1", "mail", async (t: string) => { seen.push(t); if (t === "old") throw new M.GraphError(401, "x"); return "inbox"; });
    assert.deepEqual(r, { value: "inbox" });
    assert.deepEqual(seen, ["old", "new"]);
    assert.equal(accounts[0].refresh_token, "r2", "Microsoft's rotated refresh token is kept");
  });

  await check("still rejected: marked broken, reconnect asked; next time reads as not connected", async () => {
    accounts = [outlookAccount()];
    await assert.rejects(M.withMicrosoftToken("u1", "mail", async () => { throw new M.GraphError(401, "x"); }), (e: unknown) => e instanceof M.OutlookReconnectNeeded);
    assert.equal(accounts[0].scope, "");
    const again = await M.withMicrosoftToken("u1", "mail", async () => 1);
    assert.deepEqual(again, { error: "missing_scope" });
  });

  await check("revoked at Microsoft (invalid_grant): reconnect asked", async () => {
    accounts = [{ ...outlookAccount(), expires_at: 0 }]; refresh = { ok: false, body: { error: "invalid_grant" } };
    const r = await M.withMicrosoftToken("u1", "mail", async () => 1);
    assert.deepEqual(r, { error: "missing_scope" });
    assert.equal(accounts[0].scope, "");
  });

  await check("which service: Gmail first, then Outlook, nothing when neither", async () => {
    accounts = [outlookAccount()];
    assert.equal(await M.mailSourceFor("u1"), "outlook");
    assert.equal(await M.calendarSourceFor("u1"), "outlook");
    accounts.push({ id: "g1", userId: "u1", provider: "google", scope: "openid https://www.googleapis.com/auth/gmail.readonly" });
    assert.equal(await M.mailSourceFor("u1"), "gmail");
    assert.equal(await M.calendarSourceFor("u1"), "outlook", "Google without calendar: Outlook calendar is used");
    accounts = [];
    assert.equal(await M.mailSourceFor("u1"), null);
  });

  await check("off until the keys are set", async () => {
    const id = process.env.AZURE_AD_CLIENT_ID; delete process.env.AZURE_AD_CLIENT_ID;
    accounts = [outlookAccount()];
    assert.equal(M.isOutlookConfigured(), false);
    assert.deepEqual(await M.getMicrosoftAccessToken("u1", "mail"), { accessToken: null, error: "not_configured" });
    assert.equal(await M.mailSourceFor("u1"), "gmail", "Outlook off: the original Gmail path");
    assert.equal(await M.calendarSourceFor("u1"), "google");
    process.env.AZURE_AD_CLIENT_ID = id;
  });

  await check("saving a Microsoft account drops the field our table doesn't have", async () => {
    const { authOptions } = require("@/lib/auth-options");
    assert.ok(authOptions.providers.some((p: any) => p.id === "azure-ad"), "Outlook sign-in is on when keys are set");
    await authOptions.adapter.linkAccount({ userId: "u1", type: "oauth", provider: "azure-ad", providerAccountId: "ms-1", access_token: "a", ext_expires_in: 3599, expires_at: 1 });
    assert.equal(created.ext_expires_in, undefined);
    assert.equal(created.access_token, "a");
    assert.equal(created.providerAccountId, "ms-1");
  });

  console.log(results.join("\n")); console.log(fails ? `outlook-test: ${fails} FAILED` : "outlook-test: all passed"); process.exit(fails ? 1 : 0);
})();
