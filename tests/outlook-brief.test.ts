// Morning brief "waiting on your reply" from Outlook: same rows and rules as
// Gmail (lib/unanswered), two Graph calls, token retry, and Gmail untouched
// when Outlook is off. No network: Prisma and fetch are stubbed.
import assert from "node:assert/strict";
process.env.AZURE_AD_CLIENT_ID = "test-client";
process.env.AZURE_AD_CLIENT_SECRET = "test-secret";
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

let accounts: any[] = [];
D("account", {
  findFirst: async (a: any) => accounts.find((x) => x.userId === a.where.userId && x.provider === a.where.provider) ?? null,
  findMany: async (a: any) => accounts.filter((x) => x.userId === a.where.userId && a.where.provider.in.includes(x.provider)),
  update: async (a: any) => { const x = accounts.find((y) => y.id === a.where.id); Object.assign(x, a.data); return x; },
  updateMany: async (a: any) => { const hit = accounts.filter((x) => x.userId === a.where.userId && x.provider === a.where.provider); hit.forEach((x) => Object.assign(x, a.data)); return { count: hit.length }; },
});

const now = new Date("2026-12-02T08:00:00Z");
const ago = (days: number, hours = 0) => new Date(now.getTime() - days * 86_400_000 - hours * 3_600_000).toISOString();
const ME = "me@uni.edu";
const person = (name: string, address: string) => ({ emailAddress: { name, address } });

// Conversations, as Graph returns them.
let inbox: any[] = [];
let sent: any[] = [];
let calls: string[] = [];
let graphStatus = 200;
let gmailThreads: any[] = [];
const json = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body, text: async () => "" });
(globalThis as any).fetch = async (url: string, init?: any) => {
  calls.push(url);
  if (url.includes("login.microsoftonline.com")) return json(200, { access_token: "new", expires_in: 3600, refresh_token: "r2" });
  if (url.includes("graph.microsoft.com")) {
    const auth = init?.headers?.Authorization ?? "";
    if (graphStatus === 401 || (graphStatus === 4011 && auth === "Bearer old")) return json(401, {});
    if (url.includes("/me?")) return json(200, { mail: "Me@Uni.edu" });
    if (url.includes("/mailFolders/inbox/messages")) return json(200, { value: inbox });
    if (url.includes("/mailFolders/sentitems/messages")) return json(200, { value: sent });
  }
  if (url.includes("gmail.googleapis.com")) {
    if (url.includes("/profile")) return json(200, { emailAddress: ME });
    if (url.includes("/threads?")) return json(200, { threads: gmailThreads.map((t) => ({ id: t.id })) });
    const id = decodeURIComponent(url.split("/threads/")[1].split("?")[0]);
    return json(200, gmailThreads.find((t) => t.id === id));
  }
  return json(404, {});
};

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const MS_SCOPE = "openid profile email offline_access User.Read Mail.Read Calendars.Read";
const outlookAccount = () => ({ id: "ms1", userId: "u1", provider: "azure-ad", scope: MS_SCOPE, access_token: "old", refresh_token: "r1", expires_at: Math.floor(Date.now() / 1000) + 3600 });
const googleAccount = () => ({ id: "g1", userId: "u1", provider: "google", scope: "openid email profile https://www.googleapis.com/auth/gmail.readonly", access_token: "gtok", refresh_token: "gr", expires_at: Math.floor(Date.now() / 1000) + 3600 });

const scenario = () => {
  inbox = [
    { conversationId: "omar", subject: "Quote for March", receivedDateTime: ago(5), from: person("Omar Adel", "omar@client.co"), inferenceClassification: "focused" },
    { conversationId: "sara", subject: "Lab report", receivedDateTime: ago(4), from: person("Dr Sara", "sara@uni.edu"), inferenceClassification: "focused" },
    { conversationId: "lina", subject: "Tomorrow?", receivedDateTime: ago(1), from: person("Lina", "lina@x.co"), inferenceClassification: "focused" },
    { conversationId: "bot", subject: "Your receipt", receivedDateTime: ago(6), from: person("Shop", "no-reply@shop.com"), inferenceClassification: "focused" },
    { conversationId: "promo", subject: "Sale", receivedDateTime: ago(6), from: person("Brand", "hello@brand.com"), inferenceClassification: "other" },
    // Karim wrote, I answered, he wrote again 3 days ago: waiting again.
    { conversationId: "karim", subject: "Contract", receivedDateTime: ago(10), from: person("Karim", "karim@firm.co"), inferenceClassification: "focused" },
    { conversationId: "karim", subject: "RE: Contract", receivedDateTime: ago(3), from: person("Karim", "karim@firm.co"), inferenceClassification: "focused" },
  ];
  sent = [
    { conversationId: "sara", sentDateTime: ago(3) },
    { conversationId: "karim", sentDateTime: ago(8) },
  ];
};

(async () => {
  console.error = () => {};
  const M = require("@/lib/microsoft");
  const U = require("@/lib/unanswered");

  await check("a thread waiting on me is listed; one I answered is not; two Graph calls", async () => {
    scenario(); calls = []; graphStatus = 200;
    const rows = await M.findOutlookUnansweredThreads("tok", ME, now);
    assert.deepEqual(rows, [
      { threadId: "omar", from: "Omar Adel", subject: "Quote for March", daysWaiting: 5 },
      { threadId: "karim", from: "Karim", subject: "Contract", daysWaiting: 3 },
    ]);
    assert.equal(calls.length, 2);
    assert.ok(calls.some((u) => u.includes("/me/mailFolders/inbox/messages") && decodeURIComponent(u).includes(`receivedDateTime ge ${ago(14).replace(/\.\d{3}Z$/, "Z")}`)), "inbox from the last 14 days");
    assert.ok(calls.some((u) => u.includes("/me/mailFolders/sentitems/messages")), "sent items checked");
    assert.ok(calls.every((u) => !u.includes("+")), "spaces sent as %20");
  });

  await check("age rules match Gmail: under 2 days and over 14 days left out, 2 and 14 kept", async () => {
    const row = (cid: string, days: number, hours = 0) => ({ conversationId: cid, subject: cid, receivedDateTime: ago(days, hours), from: person(cid, cid + "@x.co") });
    const rows = await (async () => {
      inbox = [row("d1", 1, 23), row("d2", 2), row("d14", 14), row("d15", 15)]; sent = [];
      return M.findOutlookUnansweredThreads("tok", ME, now);
    })();
    assert.deepEqual(rows.map((r: any) => [r.threadId, r.daysWaiting]), [["d14", 14], ["d2", 2]]);
    assert.equal(U.MIN_DAYS_WAITING, 2); assert.equal(U.MAX_DAYS_WAITING, 14);
  });

  await check("at most 10 threads (the most recent), longest wait first, like Gmail", async () => {
    inbox = Array.from({ length: 12 }, (_, i) => ({ conversationId: "c" + (i + 3), subject: "s", receivedDateTime: ago(i + 3), from: person("P" + i, `p${i}@x.co`) }));
    sent = [];
    const rows = await M.findOutlookUnansweredThreads("tok", ME, now);
    assert.equal(rows.length, 10);
    assert.deepEqual(rows.map((r: any) => r.daysWaiting), [12, 11, 10, 9, 8, 7, 6, 5, 4, 3]);
  });

  await check("same answer as the Gmail version for the same mail", async () => {
    scenario();
    const outlook = await M.findOutlookUnansweredThreads("tok", ME, now);
    const msg = (from: string, iso: string, subject = "") => ({ internalDate: String(new Date(iso).getTime()), payload: { headers: [{ name: "From", value: from }, { name: "Subject", value: subject }] } });
    // What Gmail's search would return for the same conversations (inbox, 2-14 days, no promotions).
    gmailThreads = [
      { id: "omar", messages: [msg("Omar Adel <omar@client.co>", ago(5), "Quote for March")] },
      { id: "sara", messages: [msg("Dr Sara <sara@uni.edu>", ago(4), "Lab report"), msg(`Me <${ME}>`, ago(3))] },
      { id: "bot", messages: [msg("Shop <no-reply@shop.com>", ago(6), "Your receipt")] },
      { id: "karim", messages: [msg("Karim <karim@firm.co>", ago(10), "Contract"), msg(`Me <${ME}>`, ago(8)), msg("Karim <karim@firm.co>", ago(3))] },
    ];
    const gmail = await require("@/lib/gmail").findUnansweredThreads("gtok", ME, now);
    assert.deepEqual(outlook, gmail);
  });

  const { unansweredFor } = require("@/lib/morning-brief-server");

  await check("brief: Outlook user gets the list from Graph, Gmail never called", async () => {
    scenario(); calls = []; graphStatus = 200; accounts = [outlookAccount()];
    const r = await unansweredFor("u1", now);
    assert.equal(r.status, "ok");
    assert.deepEqual(r.list.map((x: any) => x.threadId), ["omar", "karim"]);
    assert.equal(calls.filter((u) => u.includes("graph.microsoft.com")).length, 3, "mailbox address + inbox + sent");
    assert.ok(!calls.some((u) => u.includes("googleapis")));
  });

  await check("brief: rejected token refreshed and retried once", async () => {
    scenario(); calls = []; graphStatus = 4011; accounts = [outlookAccount()];
    const r = await unansweredFor("u1", now);
    assert.equal(r.status, "ok");
    assert.equal(accounts[0].access_token, "new");
  });

  await check("brief: still rejected reads as not connected, and so does a broken connection", async () => {
    scenario(); graphStatus = 401; accounts = [outlookAccount()];
    assert.deepEqual(await unansweredFor("u1", now), { list: null, status: "not_connected" });
    assert.equal(accounts[0].scope, "", "connection marked broken");
    graphStatus = 200;
    assert.deepEqual(await unansweredFor("u1", now), { list: null, status: "not_connected" }, "Gmail path: no Google account");
  });

  await check("brief: Outlook off, the Gmail path runs as before", async () => {
    const id = process.env.AZURE_AD_CLIENT_ID; delete process.env.AZURE_AD_CLIENT_ID;
    try {
      scenario(); calls = []; graphStatus = 200; accounts = [outlookAccount(), googleAccount()];
      const r = await unansweredFor("u1", now);
      assert.equal(r.status, "ok");
      assert.deepEqual(r.list.map((x: any) => x.threadId), ["omar", "karim"]);
      assert.ok(!calls.some((u) => u.includes("microsoft")), "no Microsoft calls");
      assert.ok(calls.some((u) => u.includes("gmail.googleapis.com/gmail/v1/users/me/threads?")));
      accounts = [outlookAccount()];
      assert.deepEqual(await unansweredFor("u1", now), { list: null, status: "not_connected" }, "Outlook account alone is ignored while Outlook is off");
    } finally {
      process.env.AZURE_AD_CLIENT_ID = id;
    }
  });

  console.log(results.join("\n")); console.log(fails ? `outlook-brief-test: ${fails} FAILED` : "outlook-brief-test: all passed"); process.exit(fails ? 1 : 0);
})();
