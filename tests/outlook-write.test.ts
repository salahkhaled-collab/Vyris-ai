import assert from "node:assert/strict";
process.env.AZURE_AD_CLIENT_ID = "test-client";
process.env.AZURE_AD_CLIENT_SECRET = "test-secret";
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

const SCOPE = "openid profile email offline_access User.Read Mail.Read Mail.Send Calendars.Read Calendars.ReadWrite";
const account = { id: "ms1", userId: "u1", provider: "azure-ad", scope: SCOPE, access_token: "tok", refresh_token: "r1", expires_at: Math.floor(Date.now() / 1000) + 3600 };
D("account", {
  findFirst: async (a: any) => (a.where.provider === "azure-ad" ? account : null),
  findMany: async () => [account],
  update: async () => account,
  updateMany: async () => ({ count: 1 }),
});

let rows: any[] = [];
const saved: Record<string, any> = {};
D("assignment", {
  findMany: async (a: any) => rows.filter((r) => !a.where.id || a.where.id.in.includes(r.id)),
  updateMany: async (a: any) => {
    saved[a.where.id] = a.data;
    return { count: 1 };
  },
});

const calls: { method: string; url: string; body: any }[] = [];
let reply: (method: string, url: string) => { status: number; body?: any } = (m) => (m === "POST" ? { status: 201, body: { id: "EVT1" } } : { status: 200, body: {} });
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(init.body) : null });
  if (url.includes("/me?$select")) return { ok: true, status: 200, json: async () => ({ mail: "me@uni.edu" }), text: async () => "" };
  const r = reply(init?.method ?? "GET", url);
  return { ok: r.status < 300, status: r.status, json: async () => r.body ?? {}, text: async () => (r.body ? JSON.stringify(r.body) : "") };
};

(async () => {
  console.error = () => {};
  const M = require("@/lib/microsoft");
  const W = require("@/lib/outlook-write");
  const { syncStudyCalendar } = require("@/lib/study-calendar");
  const { emailOwner } = require("@/lib/automation/engine");

  assert.equal(M.hasOutlookScope(SCOPE, "send"), true);
  assert.equal(M.hasOutlookScope(SCOPE, "calendar_write"), true);
  assert.equal(M.hasOutlookScope("Calendars.ReadWrite", "calendar"), true, "write access also allows reading");
  assert.equal(M.hasOutlookScope("Mail.Read Calendars.Read", "send"), false);
  assert.equal(M.hasOutlookScope("Mail.Read Calendars.Read", "calendar_write"), false);
  assert.ok(M.OUTLOOK_SCOPES.includes("Mail.Send") && M.OUTLOOK_SCOPES.includes("Calendars.ReadWrite"));

  assert.deepEqual(W.outlookTime("2026-12-20T21:59:00.000Z"), { dateTime: "2026-12-20T21:59:00", timeZone: "UTC" });
  assert.deepEqual(W.outlookTime("2026-12-20T23:59:00+02:00"), { dateTime: "2026-12-20T21:59:00", timeZone: "UTC" });
  assert.deepEqual(W.outlookTime("2026-12-20T09:30", "Africa/Cairo"), { dateTime: "2026-12-20T09:30", timeZone: "Africa/Cairo" });

  const scope = { userId: "u1", workspaceId: "w1", teamId: null, role: "OWNER" };
  const future = new Date(Date.now() + 3 * 86_400_000);
  const row = (id: string, extra: any = {}) => ({ id, title: "Essay", dueAt: future, doneAt: null, calendarSig: null, calendarEventId: null, course: { code: "HIS1", name: "History" }, ...extra });

  rows = [row("a1")];
  let r = await syncStudyCalendar(scope);
  assert.deepEqual(r, { connected: true, added: 1, updated: 0 });
  assert.equal(calls[0].method, "POST");
  assert.ok(calls[0].url.endsWith("/me/events"));
  assert.equal(calls[0].body.subject, "Due: Essay (HIS1)");
  assert.equal(calls[0].body.showAs, "free");
  assert.equal(calls[0].body.reminderMinutesBeforeStart, 1440);
  assert.equal(calls[0].body.start.timeZone, "UTC");
  assert.ok(calls[0].body.transactionId, "retries can't create duplicates");
  assert.equal(saved.a1.calendarEventId, "EVT1", "the Outlook event id is kept");

  calls.length = 0;
  rows = [row("a1", { title: "Essay v2", calendarSig: saved.a1.calendarSig, calendarEventId: "EVT1" })];
  r = await syncStudyCalendar(scope);
  assert.equal(calls[0].method, "PATCH");
  assert.ok(calls[0].url.endsWith("/me/events/EVT1"));
  assert.equal(r.updated, 1);

  calls.length = 0;
  reply = (m) => (m === "PATCH" ? { status: 404 } : { status: 201, body: { id: "EVT2" } });
  rows = [row("a1", { calendarSig: "old", calendarEventId: "EVT1" })];
  await syncStudyCalendar(scope);
  assert.deepEqual(calls.map((c) => c.method), ["PATCH", "POST"], "an event deleted in Outlook is created again");
  assert.equal(saved.a1.calendarEventId, "EVT2");

  calls.length = 0;
  reply = () => ({ status: 204 });
  rows = [row("a1", { doneAt: new Date(), calendarSig: "old", calendarEventId: "EVT2" })];
  await syncStudyCalendar(scope, { ids: ["a1"] });
  assert.equal(calls[0].method, "DELETE");
  assert.ok(calls[0].url.endsWith("/me/events/EVT2"));
  assert.equal(saved.a1.calendarEventId, null);

  calls.length = 0;
  reply = () => ({ status: 403 });
  rows = [row("a2")];
  r = await syncStudyCalendar(scope);
  assert.equal(r.connected, false, "no write permission asks to reconnect");

  D("user", { findUnique: async () => ({ email: "me@uni.edu" }) });
  calls.length = 0;
  reply = () => ({ status: 202 });
  const out = await emailOwner("u1", "Your Vyris brief", "FOCUS TODAY\n- Ship it\n\nOpen Vyris: https://vyris.vercel.app/dashboard");
  assert.equal(out.status, "SUCCESS");
  const send = calls.find((c) => c.url.endsWith("/me/sendMail"));
  assert.ok(send, "owner emails go out through Outlook when Gmail isn't connected");
  assert.equal(send!.body.message.toRecipients[0].emailAddress.address, "me@uni.edu");
  assert.equal(send!.body.message.body.contentType, "HTML");

  console.log("outlook-write: ok");
})().catch((e) => {
  console.log(e);
  process.exit(1);
});
