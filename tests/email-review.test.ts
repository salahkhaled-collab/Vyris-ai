import assert from "node:assert/strict";
import { prisma } from "@/lib/prisma";
import type { InboxMessage } from "@/lib/gmail";
import { parseEmailProposals, pickForScan, skipReason } from "@/lib/email-tasks";
import { countPending, decideProposal, getReplyDraft, listPending, parseEdits, scanMailbox, type ScanDeps } from "@/lib/email-tasks-server";

const msg = (id: string, over: Partial<InboxMessage> = {}): InboxMessage => ({
  id,
  threadId: "t" + id,
  from: "Mona",
  fromEmail: "Mona <mona@acme.com>",
  subject: "Contract for Acme",
  snippet: "Can you send the signed contract by Friday?",
  unread: true,
  timestamp: "2026-12-16T09:00:00.000Z",
  labels: ["INBOX"],
  bulk: false,
  ...over,
});

assert.equal(skipReason(msg("1"), "me@x.com"), null);
assert.equal(skipReason(msg("1", { bulk: true }), null), "bulk");
assert.equal(skipReason(msg("1", { fromEmail: "no-reply@shop.com" }), null), "automated");
assert.equal(skipReason(msg("1", { fromEmail: "Shop <newsletter@shop.com>" }), null), "automated");
assert.equal(skipReason(msg("1", { labels: ["INBOX", "CATEGORY_PROMOTIONS"] }), null), "category");
assert.equal(skipReason(msg("1", { fromEmail: "Me <me@x.com>" }), "me@x.com"), "self");
assert.equal(skipReason(msg("1", { subject: "Vyris daily digest — Monday", fromEmail: "digest@vyris.app" }), "me@x.com"), "vyris");

const since = new Date("2026-12-15T00:00:00.000Z");
const inbox = [
  msg("old", { timestamp: "2026-12-10T00:00:00.000Z" }),
  msg("a", { timestamp: "2026-12-16T08:00:00.000Z" }),
  msg("news", { timestamp: "2026-12-16T08:30:00.000Z", bulk: true }),
  msg("b", { timestamp: "2026-12-16T09:00:00.000Z" }),
  msg("c", { timestamp: "2026-12-16T10:00:00.000Z" }),
];
const scanPick = pickForScan(inbox, new Set(["a"]), null, since, 1);
assert.deepEqual(scanPick.picked.map((m) => m.id), ["b"], "skips seen, old and bulk; oldest first; capped");
assert.equal(scanPick.newest?.toISOString(), "2026-12-16T09:00:00.000Z", "stops before the first email over the cap");
assert.equal(pickForScan(inbox, new Set(), null, since, 5).newest?.toISOString(), "2026-12-16T10:00:00.000Z");
assert.equal(pickForScan([msg("n", { bulk: true })], new Set(), null, since, 5).picked.length, 0);
console.log("email-review filter: ok");

const ids = ["m1", "m2"];
assert.equal(parseEmailProposals("", ids, []), null, "empty reply");
assert.equal(parseEmailProposals("Sorry, I can't help.", ids, []), null, "prose");
assert.equal(parseEmailProposals('{"emails": "nope"}', ids, []), null, "wrong shape");
assert.equal(parseEmailProposals('{"emails": [', ids, []), null, "truncated");
assert.deepEqual(parseEmailProposals('{"emails": []}', ids, []), {});
const parsed = parseEmailProposals(
  'Here you go: {"emails":[' +
    '{"id":"m1","note":null,"tasks":[{"title":"  Send the signed contract ","dueDate":"2026-12-18","priority":"high","projectId":"p1"},' +
    '{"title":"send the signed contract"},{"title":null},{"title":"Book a call","dueDate":"2026-02-30","priority":"whenever","projectId":"p-other"},' +
    '{"title":"Third"},{"title":"Fourth"}],"reply":"Hi Mona, sending today."},' +
    '{"id":"m2","tasks":null,"reply":"  "},{"id":"intruder","tasks":[{"title":"x"}]},null,"x"]}',
  ids,
  ["p1"]
)!;
assert.deepEqual(Object.keys(parsed).sort(), ["m1", "m2"], "unknown ids dropped");
assert.deepEqual(parsed.m1.tasks[0], { title: "Send the signed contract", dueDate: "2026-12-18", priority: "HIGH", projectId: "p1" });
assert.deepEqual(parsed.m1.tasks[1], { title: "Book a call", dueDate: null, priority: "MEDIUM", projectId: null }, "bad date, priority and project cleared");
assert.equal(parsed.m1.tasks.length, 3, "duplicates and empty titles dropped, capped at 3");
assert.equal(parsed.m1.note, "");
assert.equal(parsed.m1.reply, "Hi Mona, sending today.");
assert.deepEqual(parsed.m2, { note: "", tasks: [], reply: null });
console.log("email-review parser: ok");

assert.deepEqual(parseEdits({ title: " Ship ", dueDate: "2026-12-20", priority: "URGENT", projectId: "" }), {
  title: "Ship",
  dueDate: new Date("2026-12-20"),
  priority: "URGENT",
  projectId: null,
});
assert.ok("error" in parseEdits({ title: "  " }));
assert.ok("error" in parseEdits({ priority: "SOON" }));
assert.ok("error" in parseEdits({ dueDate: "never" }));

type Row = Record<string, any>;
const db: Record<string, Row[]> = { emailScanState: [], emailScanItem: [], emailProposal: [], project: [], task: [], activityEvent: [] };
let seq = 0;
const nextId = (p: string) => `${p}${++seq}`;

function rel(model: string, row: Row, key: string): any {
  if (model === "emailProposal" && key === "item") return db.emailScanItem.find((i) => i.id === row.itemId);
  if (model === "emailScanItem" && key === "proposals") return db.emailProposal.filter((p) => p.itemId === row.id);
  return undefined;
}
function match(model: string, row: Row, where: any): boolean {
  if (!where) return true;
  return Object.entries(where).every(([k, v]: [string, any]) => {
    if (k === "OR") return (v as any[]).some((w) => match(model, row, w));
    if (k === "AND") return (v as any[]).every((w) => match(model, row, w));
    const related = rel(model, row, k);
    if (related !== undefined) {
      if (Array.isArray(related)) return v.some ? related.some((r) => match("emailProposal", r, v.some)) : true;
      return match("emailScanItem", related, v);
    }
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) return v.in.includes(row[k]);
      if ("lt" in v) return row[k] < v.lt;
      if ("not" in v) return row[k] !== v.not;
      return false;
    }
    return row[k] === v;
  });
}
function pick(row: Row, select: any, model: string): Row {
  if (!select) return { ...row };
  const out: Row = {};
  for (const [k, v] of Object.entries(select) as [string, any][]) {
    const r = rel(model, row, k);
    if (r === undefined) out[k] = row[k];
    else if (Array.isArray(r)) out[k] = r.filter((x) => match("emailProposal", x, v.where)).map((x) => pick(x, v.select, "emailProposal"));
    else out[k] = pick(r, v.select, "emailScanItem");
  }
  return out;
}
function model(name: string, extra: Row = {}) {
  const rows = () => db[name];
  return {
    findMany: async (a: any = {}) => rows().filter((r) => match(name, r, a.where)).slice(0, a.take ?? 1e9).map((r) => pick(r, a.select, name)),
    findFirst: async (a: any = {}) => {
      const r = rows().find((x) => match(name, x, a.where));
      return r ? pick(r, a.select, name) : null;
    },
    findUnique: async (a: any) => {
      const r = rows().find((x) => match(name, x, a.where));
      return r ? pick(r, a.select, name) : null;
    },
    count: async (a: any = {}) => rows().filter((r) => match(name, r, a.where)).length,
    create: async (a: any) => {
      const { proposals, ...data } = a.data;
      const r = { id: nextId(name), createdAt: new Date(), ...data };
      extra.unique?.(r);
      rows().push(r);
      for (const p of proposals?.create ?? []) db.emailProposal.push({ id: nextId("ep"), status: "pending", taskId: null, projectId: null, dueDate: null, priority: null, ...p, itemId: r.id });
      return pick(r, a.select, name);
    },
    update: async (a: any) => {
      const r = rows().find((x) => match(name, x, a.where))!;
      Object.assign(r, a.data);
      return { ...r };
    },
    updateMany: async (a: any) => {
      const hit = rows().filter((r) => match(name, r, a.where));
      hit.forEach((r) => Object.assign(r, a.data));
      return { count: hit.length };
    },
    upsert: async (a: any) => {
      const r = rows().find((x) => match(name, x, a.where));
      if (r) Object.assign(r, a.update);
      else rows().push({ ...a.create });
      return {};
    },
  };
}
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });
D("emailScanState", model("emailScanState"));
D("emailScanItem", model("emailScanItem", {
  unique: (r: Row) => {
    if (db.emailScanItem.some((x) => x.userId === r.userId && x.provider === r.provider && x.messageId === r.messageId)) throw Object.assign(new Error("dup"), { code: "P2002" });
  },
}));
D("emailProposal", model("emailProposal"));
D("project", model("project"));
D("task", model("task"));
D("activityEvent", model("activityEvent"));
D("user", { findUnique: async () => ({ name: "Salah", timeZone: "Africa/Cairo" }) });
D("$transaction", async (fn: any) => fn(prisma));

const A = { userId: "uA", workspaceId: "wA", teamId: null };
const B = { userId: "uB", workspaceId: "wB", teamId: null };
db.project.push({ id: "pAcme", title: "Acme", ownerId: "uA", workspaceId: "wA", teamId: null, status: "ACTIVE" });

let aiCalls = 0;
const deps: ScanDeps = {
  read: async () => ({ provider: "gmail", mailbox: "salah@x.com", inbox: [msg("m1"), msg("m2", { bulk: true, timestamp: "2026-12-16T09:30:00.000Z" })] }),
  thread: async (_u, _p, id) => ({
    threadId: "t" + id,
    subject: "Contract for Acme",
    messages: [{ id, from: "Mona <mona@acme.com>", date: "", messageIdHeader: "<abc@acme.com>", text: "Can you send the signed contract by Friday? Thanks" }],
  }),
  complete: async () => {
    aiCalls++;
    return '{"emails":[{"id":"m1","note":"Acme needs the contract by Friday.","tasks":[{"title":"Send signed contract","dueDate":"2026-12-18","priority":"HIGH","projectId":null},{"title":"Update CRM"}],"reply":"Hi Mona, will do."}]}';
  },
};

async function main() {
  const now = new Date("2026-12-16T12:00:00.000Z");
  const first = await scanMailbox(A, now, deps);
  assert.deepEqual(first, { status: "ok", proposed: 3 });
  assert.equal(aiCalls, 1);
  const again = await scanMailbox(A, new Date("2026-12-16T13:00:00.000Z"), deps);
  assert.deepEqual(again, { status: "ok", proposed: 0 }, "same email twice gives no new proposals");
  assert.equal(aiCalls, 1, "no second AI call for mail already read");
  assert.equal(db.emailScanItem.length, 1, "bulk mail never stored");
  assert.equal(db.emailProposal.length, 3);
  assert.equal(db.emailScanState[0].newestAt.toISOString(), "2026-12-16T09:30:00.000Z", "last-scanned point covers skipped mail");

  const task = db.emailProposal.find((p) => p.title === "Send signed contract")!;
  assert.equal(task.projectId, "pAcme", "project guessed from the subject");
  assert.equal(task.dueDate.toISOString(), "2026-12-18T00:00:00.000Z");
  assert.match(task.detail, /Acme needs the contract/);
  const item = db.emailScanItem[0];
  assert.equal(item.replyTo, "mona@acme.com");
  assert.equal(item.inReplyTo, "<abc@acme.com>");
  console.log("email-review scan: ok");

  assert.equal(await countPending(A), 3);
  assert.equal(await countPending(B), 0, "B sees no count");
  assert.deepEqual(await listPending(B), [], "B sees nothing");
  assert.equal((await listPending(A))[0].proposals.length, 3);
  assert.equal(await countPending({ ...A, workspaceId: "wOther" }), 0, "other workspace of the same user sees nothing");
  assert.deepEqual(await decideProposal(B, task.id, "approve"), { ok: false, error: "not_found" }, "B can't approve A's proposal");
  assert.deepEqual(await decideProposal(B, task.id, "dismiss"), { ok: false, error: "not_found" });
  const reply = db.emailProposal.find((p) => p.kind === "reply")!;
  assert.equal(await getReplyDraft(B, reply.id), null, "B can't read A's draft");
  assert.equal(task.status, "pending");
  console.log("email-review scoping: ok");

  const [r1, r2] = await Promise.all([decideProposal(A, task.id, "approve"), decideProposal(A, task.id, "approve")]);
  const r3 = await decideProposal(A, task.id, "approve");
  assert.equal(db.task.length, 1, "double approve creates one task");
  assert.ok(r1.ok && r2.ok && r3.ok);
  const created = db.task[0];
  assert.equal(created.projectId, "pAcme");
  assert.equal(created.ownerId, "uA");
  assert.equal(created.priority, "HIGH");
  assert.equal(task.taskId, created.id, "task links back to the email");
  assert.equal(db.emailScanItem.find((i) => i.id === task.itemId)!.messageId, "m1");
  assert.equal(r3.ok && r3.already, true);

  const crm = db.emailProposal.find((p) => p.title === "Update CRM")!;
  const edited = await decideProposal(A, crm.id, "approve", { title: "Update the CRM", projectId: "pNotMine", dueDate: null });
  assert.ok(edited.ok && edited.taskId);
  const inboxProject = db.project.find((p) => p.title === "Inbox")!;
  assert.ok(inboxProject, "Inbox project created on demand");
  assert.equal(inboxProject.workspaceId, "wA");
  const t2 = db.task.find((t) => t.id === (edited as any).taskId)!;
  assert.equal(t2.projectId, inboxProject.id, "a project outside scope falls back to Inbox");
  assert.equal(t2.title, "Update the CRM");

  const draft = await getReplyDraft(A, reply.id);
  assert.deepEqual(draft?.reply, { to: "mona@acme.com", subject: "Re: Contract for Acme", threadId: "tm1", inReplyTo: "<abc@acme.com>" });
  const opened = await decideProposal(A, reply.id, "approve");
  assert.ok(opened.ok && opened.url === `/inbox?open=m1&draft=${reply.id}`);
  assert.equal(db.task.length, 2, "approving a reply never creates a task or sends");
  assert.equal(await countPending(A), 0);
  console.log("email-review approve: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
