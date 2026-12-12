import assert from "node:assert/strict";

const tokenPath = require.resolve("@/lib/google-token");
let token: string | null = "tok";
require.cache[tokenPath] = {
  id: tokenPath,
  filename: tokenPath,
  loaded: true,
  exports: { getGoogleAccessToken: async () => ({ accessToken: token }) },
} as unknown as NodeModule;

const { prisma } = require("@/lib/prisma");
const { studyEvent, studyEventId, studySig, syncStudyCalendar, removeStudyEvent } = require("@/lib/study-calendar");

const id = studyEventId("cmxj9g37r0001ak0ecudq90s4");
assert.match(id, /^[0-9a-v]{5,1024}$/, "Google event ids use base32hex characters");
assert.equal(studyEventId("x"), studyEventId("x"), "same assignment, same event id");

const due = new Date("2026-12-20T21:59:00Z");
const ev = studyEvent({ id: "a1", title: "Lab report 3", dueAt: due, course: { code: "CS201", name: "Data Structures" } });
assert.equal(ev.summary, "Due: Lab report 3 (CS201)");
assert.equal(ev.start.dateTime, due.toISOString());
assert.equal(new Date(ev.end.dateTime).getTime() - due.getTime(), 15 * 60_000);
assert.equal(ev.transparency, "transparent");
assert.deepEqual(ev.reminders.overrides.map((o: any) => o.minutes), [1440, 60]);
assert.equal(studyEvent({ id: "a2", title: "Essay", dueAt: due, course: { code: null, name: "History" } }).summary, "Due: Essay (History)");
assert.equal(studyEvent({ id: "a3", title: "Essay", dueAt: due, course: null }).summary, "Due: Essay");

const future = new Date(Date.now() + 3 * 86_400_000);
const past = new Date(Date.now() - 2 * 3_600_000);
let rows: any[] = [];
const saved: Record<string, string> = {};
let seenWhere: any = null;
Object.defineProperty(prisma, "assignment", {
  configurable: true,
  value: {
    findMany: async (a: any) => {
      seenWhere = a.where;
      return rows.filter((r) => !a.where.id || a.where.id.in.includes(r.id));
    },
    updateMany: async (a: any) => {
      saved[a.where.id] = a.data.calendarSig;
      return { count: 1 };
    },
  },
});

const calls: { method: string; url: string }[] = [];
let statusFor: (method: string, url: string) => number = () => 200;
let errorBody = "";
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push({ method: init.method, url });
  return { status: statusFor(init.method, url), text: async () => errorBody };
};

const scope = { userId: "u1", workspaceId: "w1", teamId: null, role: "OWNER" };
const row = (id: string, dueAt: Date, extra: any = {}) => ({ id, title: id, dueAt, doneAt: null, calendarSig: null, course: null, ...extra });

(async () => {
  rows = [row("new1", future), row("done1", future, { doneAt: new Date() }), row("past1", past)];
  let r = await syncStudyCalendar(scope);
  assert.deepEqual(r, { connected: true, added: 1, updated: 0 });
  assert.deepEqual(calls.map((c) => c.method), ["POST"], "only the open future one is added");
  assert.ok(saved.new1, "signature saved");
  assert.equal(seenWhere.userId, "u1");
  assert.equal(seenWhere.workspaceId, "w1");

  calls.length = 0;
  rows = [row("new1", future, { calendarSig: saved.new1 })];
  r = await syncStudyCalendar(scope);
  assert.equal(calls.length, 0, "unchanged assignment makes no calls");

  rows = [row("new1", new Date(future.getTime() + 86_400_000), { calendarSig: saved.new1 })];
  r = await syncStudyCalendar(scope);
  assert.deepEqual(calls.map((c) => c.method), ["PATCH"], "moved due date patches the event");
  assert.equal(r.updated, 1);

  calls.length = 0;
  rows = [row("gone", future, { calendarSig: "old" })];
  statusFor = (m) => (m === "PATCH" ? 404 : 200);
  r = await syncStudyCalendar(scope);
  assert.deepEqual(calls.map((c) => c.method), ["PATCH", "POST"], "event missing in Google is created again");

  calls.length = 0;
  rows = [row("dup", future)];
  statusFor = (m) => (m === "POST" ? 409 : 200);
  r = await syncStudyCalendar(scope);
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH"], "an existing event with the same id is updated, not duplicated");

  calls.length = 0;
  rows = [row("x1", future), row("x2", future)];
  statusFor = () => 403;
  errorBody = '{"error":{"errors":[{"reason":"insufficientPermissions"}]}}';
  r = await syncStudyCalendar(scope);
  assert.equal(r.connected, false, "no calendar permission stops the run");
  assert.equal(calls.length, 1);

  calls.length = 0;
  errorBody = '{"error":{"errors":[{"reason":"rateLimitExceeded"}]}}';
  r = await syncStudyCalendar(scope);
  assert.equal(r.connected, true, "a rate limit is not a missing connection");

  calls.length = 0;
  statusFor = () => 500;
  rows = Array.from({ length: 40 }, (_, i) => row(`f${i}`, future));
  r = await syncStudyCalendar(scope);
  assert.equal(calls.length, 3, "stops after 3 failures in a row");
  errorBody = "";

  calls.length = 0;
  statusFor = () => 200;
  rows = [row("moved", new Date(Date.now() - 3 * 86_400_000), { calendarSig: "old" })];
  r = await syncStudyCalendar(scope, { ids: ["moved"] });
  assert.deepEqual(calls.map((c) => c.method), ["PATCH"], "a due date moved into the past still moves the event");

  calls.length = 0;
  rows = [row("fin", future, { doneAt: new Date(), calendarSig: "old" })];
  r = await syncStudyCalendar(scope, { ids: ["fin"] });
  assert.deepEqual(calls.map((c) => c.method), ["DELETE"], "marking done removes the event");
  assert.equal(saved.fin, null, "and clears the signature so undoing adds it back");

  calls.length = 0;
  statusFor = () => 200;
  rows = Array.from({ length: 40 }, (_, i) => row(`m${i}`, future));
  r = await syncStudyCalendar(scope);
  assert.equal(r.added, 25, "at most 25 per run");

  calls.length = 0;
  rows = [row("only", future), row("other", future)];
  await syncStudyCalendar(scope, { ids: ["only"] });
  assert.equal(calls.length, 1, "ids limits the run");

  token = null;
  calls.length = 0;
  r = await syncStudyCalendar(scope);
  assert.deepEqual(r, { connected: false, added: 0, updated: 0 });
  assert.equal(calls.length, 0, "no Google connection, no calls");
  await removeStudyEvent("u1", "a1");
  assert.equal(calls.length, 0);

  token = "tok";
  await removeStudyEvent("u1", "a1");
  assert.equal(calls[0].method, "DELETE");
  assert.ok(calls[0].url.endsWith(studyEventId("a1")));

  console.log("study-calendar: ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
