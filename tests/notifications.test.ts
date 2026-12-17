import assert from "node:assert/strict";
let me: any = { id: "uA", email: "a@x.co", name: "Amal" };
const naPath = require.resolve("next-auth");
require.cache[naPath] = { id: naPath, filename: naPath, loaded: true, exports: { getServerSession: async () => (me ? { user: me } : null) } } as unknown as NodeModule;
const pushed: any[] = [];
let pushStatus = 201;
const wpPath = require.resolve("web-push");
require.cache[wpPath] = {
  id: wpPath, filename: wpPath, loaded: true,
  exports: {
    setVapidDetails: () => {},
    sendNotification: async (sub: any, body: string) => {
      if (pushStatus !== 201) throw Object.assign(new Error("gone"), { statusCode: pushStatus });
      pushed.push({ endpoint: sub.endpoint, ...JSON.parse(body) });
    },
  },
} as unknown as NodeModule;
process.env.VAPID_PUBLIC_KEY = "pub";
process.env.VAPID_PRIVATE_KEY = "priv";
delete process.env.VAPID_SUBJECT;
process.env.ADMIN_EMAILS = "owner@vyris.app, second@vyris.app";

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

let rows: any[] = [];
let createFails = false;
const matches = (r: any, w: any = {}): boolean =>
  Object.entries(w).every(([k, v]: [string, any]) => {
    if (k === "OR") return v.some((o: any) => matches(r, o));
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) return v.in.includes(r[k]);
      if ("lt" in v) return r[k] < v.lt;
    }
    return r[k] === v;
  });
D("notification", {
  create: async (a: any) => {
    if (createFails) throw new Error("Can't reach database server");
    if (a.data.dedupeKey && rows.some((r) => r.userId === a.data.userId && r.dedupeKey === a.data.dedupeKey)) throw Object.assign(new Error("unique"), { code: "P2002" });
    const r = { id: "n" + rows.length, readAt: null, createdAt: new Date(), ...a.data };
    rows.push(r);
    return { id: r.id };
  },
  findMany: async (a: any) => rows.filter((r) => matches(r, a.where)).reverse(),
  count: async (a: any) => rows.filter((r) => matches(r, a.where)).length,
  updateMany: async (a: any) => { const hit = rows.filter((r) => matches(r, a.where)); hit.forEach((r) => Object.assign(r, a.data)); return { count: hit.length }; },
  deleteMany: async () => ({ count: 0 }),
});
const muted: Record<string, string[]> = {};
D("user", {
  findUnique: async (a: any) => ({ pushMuted: muted[a.where.id] ?? [] }),
  findMany: async (a: any) => a.where.id.in.filter((id: string) => ["uA", "uB"].includes(id)).map((id: string) => ({ id })),
});
let subs: any[] = [];
D("pushSubscription", {
  findMany: async (a: any) => subs.filter((s) => s.userId === a.where.userId),
  update: async () => { throw new Error("notify must not touch lastSentAt"); },
  delete: async (a: any) => { subs = subs.filter((s) => s.id !== a.where.id); },
});
D("task", { findFirst: async () => ({ projectId: "p1" }) });
D("activityEvent", { create: async () => ({}) });
const comments: any[] = [];
D("comment", { create: async (a: any) => { const c = { id: "c" + comments.length, ...a.data }; comments.push(c); return c; } });
const req = (b: unknown) => ({ json: async () => b }) as any;

(async () => {
  console.error = () => {};
  const N = require("@/lib/notify");
  const { vapidSubject } = require("@/lib/push-server");

  await check("VAPID subject falls back to the first admin email, never empty", () => {
    assert.equal(vapidSubject(), "mailto:owner@vyris.app");
    process.env.VAPID_SUBJECT = "not a url";
    assert.equal(vapidSubject(), "mailto:owner@vyris.app");
    process.env.VAPID_SUBJECT = "mailto:ops@vyris.app";
    assert.equal(vapidSubject(), "mailto:ops@vyris.app");
    delete process.env.VAPID_SUBJECT;
    const keep = process.env.ADMIN_EMAILS; delete process.env.ADMIN_EMAILS;
    assert.match(vapidSubject(), /^https:\/\//);
    process.env.ADMIN_EMAILS = keep;
  });

  await check("notify never throws into the caller", async () => {
    createFails = true;
    assert.equal(await N.notify("uA", "ws_test", "mention", "t", "b", "/x"), false);
    createFails = false;
  });

  await check("writes in-app and pushes when the user has push on", async () => {
    subs = [{ id: "s1", userId: "uB", endpoint: "https://fcm.googleapis.com/fcm/send/1", p256dh: "k", auth: "a" }];
    assert.equal(await N.notify("uB", "ws_test", "assigned", "A task was assigned to you", "Invoice", "/tasks?task=t1"), true);
    assert.equal(rows.length, 1); assert.equal(pushed.length, 1); assert.equal(pushed[0].url, "/tasks?task=t1");
  });

  await check("dedupe: a retried cron with the same key sends nothing twice", async () => {
    pushed.length = 0;
    assert.equal(await N.notify("uB", "ws_test", "review", "3 suggestions", "b", "/review", "review:2026-12-17T08"), true);
    assert.equal(await N.notify("uB", "ws_test", "review", "3 suggestions", "b", "/review", "review:2026-12-17T08"), false);
    assert.equal(rows.filter((r) => r.dedupeKey === "review:2026-12-17T08").length, 1);
    assert.equal(pushed.length, 1);
  });

  await check("muted kinds and 'due' stay in-app only", async () => {
    pushed.length = 0;
    muted.uB = ["bot"];
    assert.equal(await N.notify("uB", "ws_test", "bot", "Bot finished", "b", "/bots"), true);
    assert.equal(await N.notify("uB", "ws_test", "due", "2 tasks need you today", "b", "/tasks", "due:ws_test:2026-12-01"), true);
    assert.equal(pushed.length, 0);
    assert.deepEqual(N.parseMuted(["bot", "bot", "mention"]), ["bot", "mention"]);
    assert.equal(N.parseMuted(["due"]), null);
    assert.equal(N.parseMuted("bot"), null);
  });

  await check("expired subscriptions (410) are removed", async () => {
    pushStatus = 410;
    await N.notify("uB", "ws_test", "mention", "x", "y", "/z");
    assert.equal(subs.length, 0);
    pushStatus = 201;
  });

  await check("assigning yourself or re-saving the same assignee is quiet", async () => {
    const before = rows.length;
    assert.equal(await N.notifyAssigned("uA", "ws_test", { id: "t", title: "T" }, "uA"), false);
    assert.equal(await N.notifyAssigned("uA", "ws_test", { id: "t", title: "T" }, "uB", "uB"), false);
    assert.equal(await N.notifyAssigned("uA", "ws_test", { id: "t", title: "T" }, null), false);
    assert.equal(rows.length, before);
  });

  await check("@mention in a comment notifies the mentioned member only (not the author, not outsiders)", async () => {
    const { POST } = require("@/app/api/comments/route");
    me = { id: "uA", email: "a@x.co", name: "Amal" };
    const res = await POST(req({ targetKind: "TASK", targetId: "t1", body: "@Badr can you check this?", mentions: ["uB", "uA", "uOutsider"] }));
    assert.equal(res.status, 200);
    const got = rows.filter((r) => r.kind === "mention" && r.dedupeKey === `mention:${comments[0].id}`);
    assert.deepEqual(got.map((r) => r.userId), ["uB"]);
    assert.equal(got[0].title, "Amal mentioned you");
    assert.equal(got[0].link, "/tasks?task=t1");
    assert.equal(got[0].workspaceId, "ws_test");
  });

  await check("scoping: B can't read or mark A's notifications", async () => {
    await N.notify("uA", "ws_test", "assigned", "for A", "secret", "/tasks");
    const aId = rows[rows.length - 1].id;
    await N.notify("uB", "ws_other", "assigned", "other workspace", "b", "/tasks");
    const { GET, PATCH } = require("@/app/api/notifications/route");
    me = { id: "uB", email: "b@x.co", name: "Badr" };
    const list = await (await GET()).json();
    assert.ok(list.items.length > 0);
    assert.ok(list.items.every((n: any) => n.title !== "for A" && n.title !== "other workspace"));
    assert.equal(list.unread, list.items.filter((n: any) => !n.readAt).length);
    const r1 = await (await PATCH(req({ ids: [aId] }))).json();
    assert.equal(r1.updated, 0);
    assert.equal(rows.find((r) => r.id === aId).readAt, null);
    const r2 = await (await PATCH(req({ all: true }))).json();
    assert.equal(r2.updated, list.unread);
    assert.equal(rows.find((r) => r.id === aId).readAt, null, "mark all read stays inside B's own rows");
    assert.equal((await (await GET()).json()).unread, 0);
    assert.equal((await PATCH(req({}))).status, 400);
    me = null;
    assert.equal((await GET()).status, 401);
  });

  await check("withDbRetry retries with backoff, then gives up loudly", async () => {
    let n = 0;
    assert.equal(await N.withDbRetry("t", async () => { if (++n < 3) throw new Error("Can't reach database server"); return "ok"; }, [1, 1]), "ok");
    assert.equal(n, 3);
    n = 0;
    await assert.rejects(N.withDbRetry("t", async () => { n++; throw new Error("down"); }, [1, 1]));
    assert.equal(n, 3);
  });

  await check("due-task digest: one in-app notification per user and workspace, once a day", async () => {
    const now = new Date("2026-12-17T05:00:00Z");
    D("task", { findMany: async () => [
      { dueDate: new Date("2026-12-15T00:00:00Z"), ownerId: "uA", assigneeId: null, project: { workspaceId: "ws_test" } },
      { dueDate: new Date("2026-12-17T00:00:00Z"), ownerId: "uA", assigneeId: null, project: { workspaceId: "ws_test" } },
      { dueDate: new Date("2026-12-17T00:00:00Z"), ownerId: "uA", assigneeId: "uB", project: { workspaceId: "ws_test" } },
    ] });
    pushed.length = 0;
    assert.deepEqual(await N.notifyDueTasks(now, Date.now() + 5000), { users: 2, sent: 2 });
    assert.deepEqual(await N.notifyDueTasks(now, Date.now() + 5000), { users: 2, sent: 0 });
    const a = rows.find((r) => r.kind === "due" && r.userId === "uA");
    assert.equal(a.title, "2 tasks need you today"); assert.equal(a.body, "1 overdue, 1 due today");
    assert.equal(pushed.length, 0);
  });

  for (const r of results) console.log(r);
  console.log(fails ? `notifications: ${fails} failed` : "notifications: ok");
  process.exit(fails ? 1 : 0);
})();
