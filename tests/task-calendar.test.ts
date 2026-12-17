import assert from "node:assert/strict";

const mock = (path: string, exports: unknown) => {
  const p = require.resolve(path);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeModule;
};

let token: string | null = "tok";
mock("@/lib/google-token", { getGoogleAccessToken: async () => ({ accessToken: token }) });
let me: { id: string } | null = { id: "u1" };
mock("next-auth", { getServerSession: async () => (me ? { user: me } : null) });
mock("@/lib/automation/engine", { afterTaskStatusChange: async () => {} });
mock("@/lib/activity", { logActivity: async () => {} });

const { prisma } = require("@/lib/prisma");
const tc = require("@/lib/task-calendar");
const { taskEvent, taskEventId, taskSig, planFor, syncTaskCalendar, syncTasksToCalendar, removeTaskEvents, calendarTaskWhere, myCalendarTasksWhere } = tc;

const id = taskEventId("cmxj9g37r0001ak0ecudq90s4");
assert.match(id, /^[0-9a-v]{5,1024}$/, "Google event ids use base32hex characters");
assert.notEqual(taskEventId("x"), require("@/lib/study-calendar").studyEventId("x"), "task and assignment ids never collide");

const allDay = taskEvent({ id: "t1", title: "Send contract", dueDate: new Date("2026-12-20T00:00:00.000Z") });
assert.equal(allDay.summary, "Task due: Send contract");
assert.deepEqual(allDay.start, { date: "2026-12-20" }, "midnight UTC is an all-day event");
assert.deepEqual(allDay.end, { date: "2026-12-21" });
const timed = taskEvent({ id: "t1", title: "Call", dueDate: new Date("2026-12-20T14:30:00.000Z") });
assert.equal(timed.start.dateTime, "2026-12-20T14:30:00.000Z", "a time makes a timed event");
assert.equal(new Date(timed.end.dateTime).getTime() - new Date(timed.start.dateTime).getTime(), 30 * 60_000);
assert.notEqual(taskSig(allDay), taskSig(timed));

const { outlookBody } = require("@/lib/study-calendar");
const ob = outlookBody(allDay);
assert.equal(ob.isAllDay, true);
assert.equal(ob.start.dateTime, "2026-12-20T00:00:00");
assert.equal(ob.end.dateTime, "2026-12-21T00:00:00");
assert.equal(outlookBody(timed).isAllDay, false);

const scoped = calendarTaskWhere("u1");
assert.deepEqual(scoped.OR, [{ assigneeId: "u1" }, { assigneeId: null, ownerId: "u1" }], "the assignee holds the event, else the owner");
assert.deepEqual(scoped.project, { workspace: { isDemo: false, members: { some: { userId: "u1" } } } }, "only real workspaces the user is still in");
assert.deepEqual(myCalendarTasksWhere({ userId: "u1", workspaceId: "w1", teamId: null }).project, { workspaceId: "w1" });

const now = Date.now();
const future = new Date(now + 3 * 86_400_000);
const row = (over: any = {}) => ({
  id: "t1", title: "Send contract", dueDate: future, status: "TODO", ownerId: "u1", assigneeId: null,
  calendarEventId: null, calendarSig: null, calendarUserId: null, calendarError: null, ...over,
});
assert.equal(planFor(row(), "u1", false, true, now).action, "skip", "opt-in off adds nothing");
assert.equal(planFor(row(), "u1", true, false, now).action, "skip", "out of scope adds nothing");
assert.equal(planFor(row({ assigneeId: "u2" }), "u1", true, true, now).action, "skip", "someone else's task stays off my calendar");
const put = planFor(row(), "u1", true, true, now);
assert.equal(put.action, "put");
assert.equal(put.isNew, true);
assert.equal(planFor(row({ calendarUserId: "u1", calendarSig: put.sig }), "u1", true, true, now).action, "skip", "unchanged makes no call");
assert.equal(planFor(row({ calendarUserId: "u1", calendarSig: put.sig, calendarError: "x" }), "u1", true, true, now).action, "put", "an earlier failure is retried");
assert.equal(planFor(row({ status: "DONE", calendarUserId: "u1", calendarSig: "s" }), "u1", true, true, now).action, "remove", "done removes the event");
assert.equal(planFor(row({ dueDate: null, calendarUserId: "u1", calendarSig: "s" }), "u1", true, true, now).action, "remove", "clearing the date removes it");
assert.equal(planFor(row({ calendarUserId: "u1", calendarSig: "s" }), "u1", false, true, now).action, "remove", "turning the setting off removes it");
assert.equal(planFor(row({ assigneeId: "u2", calendarUserId: "u1", calendarSig: "s" }), "u1", true, true, now).action, "remove", "reassigning moves it off my calendar");
assert.equal(planFor(row({ calendarUserId: "u2", calendarSig: "s" }), "u1", true, true, now).action, "skip", "waits until the old holder's event is removed");
assert.equal(planFor(row({ dueDate: new Date(now - 3 * 86_400_000) }), "u1", true, true, now).action, "skip", "old overdue tasks are not added");

let enabled: boolean | null = true;
let rows: any[] = [];
const saved: Record<string, any> = {};
let findManyCalls: any[] = [];
let failPrisma = false;
Object.defineProperty(prisma, "user", {
  configurable: true,
  value: {
    findUnique: async () => ({ taskCalendar: enabled }),
    update: async (a: any) => {
      enabled = a.data.taskCalendar;
      return {};
    },
  },
});
Object.defineProperty(prisma, "task", {
  configurable: true,
  value: {
    findMany: async (a: any) => {
      if (failPrisma) throw new Error("db down");
      findManyCalls.push(a.where);
      const ids: string[] | undefined = a.where.id?.in ?? a.where.AND?.[0]?.id?.in;
      return rows.filter((r) => !ids || ids.includes(r.id));
    },
    findFirst: async () => rows[0] ?? null,
    update: async (a: any) => {
      const r = rows.find((x) => x.id === a.where.id);
      Object.assign(r, a.data);
      return { ...r, assignee: null };
    },
    updateMany: async (a: any) => {
      saved[a.where.id] = { ...(saved[a.where.id] ?? {}), ...a.data };
      const r = rows.find((x) => x.id === a.where.id);
      if (r) Object.assign(r, a.data);
      return { count: 1 };
    },
  },
});

const calls: { method: string; url: string }[] = [];
let statusFor: (method: string, url: string) => number = () => 200;
(globalThis as any).fetch = async (url: string, init: any) => {
  calls.push({ method: init.method, url });
  return { status: statusFor(init.method, url), text: async () => "" };
};

(async () => {
  rows = [row()];
  let r = await syncTaskCalendar("u1", { ids: ["t1"] });
  assert.equal(r.added, 1);
  assert.deepEqual(calls.map((c) => c.method), ["POST"], "new task with a due date creates an event");
  assert.ok(calls[0].url.endsWith("/events"));
  assert.equal(saved.t1.calendarUserId, "u1");
  assert.ok(saved.t1.calendarSig);
  assert.equal(saved.t1.calendarError, null);

  calls.length = 0;
  r = await syncTaskCalendar("u1", { ids: ["t1"] });
  assert.equal(calls.length, 0, "unchanged task makes no calls");

  rows[0].title = "Send signed contract";
  r = await syncTaskCalendar("u1", { ids: ["t1"] });
  assert.deepEqual(calls.map((c) => c.method), ["PATCH"], "renamed task patches the same event");
  assert.ok(calls[0].url.endsWith(taskEventId("t1")));

  calls.length = 0;
  rows[0].status = "DONE";
  r = await syncTaskCalendar("u1", { ids: ["t1"] });
  assert.deepEqual(calls.map((c) => c.method), ["DELETE"], "completing removes the event");
  assert.equal(rows[0].calendarSig, null);
  assert.equal(rows[0].calendarUserId, null);

  calls.length = 0;
  rows[0].status = "TODO";
  statusFor = (m) => (m === "POST" ? 409 : 200);
  r = await syncTaskCalendar("u1", { ids: ["t1"] });
  assert.deepEqual(calls.map((c) => c.method), ["POST", "PATCH"], "reopening restores the same event id");
  statusFor = () => 200;

  calls.length = 0;
  enabled = false;
  rows = [row({ id: "t2" })];
  r = await syncTaskCalendar("u1", { ids: ["t2"] });
  assert.equal(calls.length, 0, "opt-in off: nothing is sent");
  rows = [row({ id: "t3", calendarUserId: "u1", calendarSig: "s" })];
  r = await syncTaskCalendar("u1");
  assert.deepEqual(calls.map((c) => c.method), ["DELETE"], "turning it off cleans up events Vyris made");
  enabled = true;

  calls.length = 0;
  statusFor = () => 500;
  rows = [row({ id: "t4" })];
  r = await syncTaskCalendar("u1", { ids: ["t4"] });
  assert.equal(saved.t4.calendarError, "Calendar update failed", "a failure is recorded on the task");
  assert.equal(rows[0].calendarSig, null, "and nothing is marked synced");
  statusFor = () => 200;
  calls.length = 0;
  r = await syncTaskCalendar("u1");
  assert.deepEqual(calls.map((c) => c.method), ["POST"], "the next run retries it");
  assert.equal(saved.t4.calendarError, null);

  calls.length = 0;
  token = null;
  rows = [row({ id: "t5" })];
  r = await syncTaskCalendar("u1", { ids: ["t5"] });
  assert.equal(r.connected, false);
  assert.equal(calls.length, 0, "no calendar connected, no calls");
  assert.equal(saved.t5.calendarError, "Calendar not connected");
  token = "tok";

  calls.length = 0;
  rows = [row({ id: "t6", assigneeId: "u2", calendarUserId: "u1", calendarSig: "s" })];
  await syncTasksToCalendar(["t6"]);
  assert.deepEqual(calls.map((c) => c.method), ["DELETE", "POST"], "reassigning removes from the old holder, then adds for the new one");
  assert.equal(rows[0].calendarUserId, "u2");

  calls.length = 0;
  failPrisma = true;
  await syncTasksToCalendar(["t6"]);
  failPrisma = false;
  (globalThis as any).fetch = async () => {
    throw new Error("network down");
  };
  rows = [row({ id: "t7" })];
  await syncTasksToCalendar(["t7"]);
  assert.equal(saved.t7.calendarError, "Calendar update failed", "errors never escape the sync");
  await removeTaskEvents([{ id: "t7", calendarEventId: null, calendarUserId: "u1", calendarSig: "s" }]);

  findManyCalls = [];
  const { PATCH } = require("@/app/api/tasks/[id]/route");
  rows = [row({ id: "t8", title: "Old" })];
  const req = { json: async () => ({ title: "New title" }) };
  const res = await PATCH(req, { params: { id: "t8" } });
  assert.equal(res.status, 200, "the task save succeeds even when the calendar is down");
  assert.equal(rows[0].title, "New title");
  assert.equal(saved.t8.calendarError, "Calendar update failed");

  console.log("task-calendar: ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
