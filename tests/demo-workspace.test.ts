import assert from "node:assert/strict";

const mock = (path: string, exports: unknown) => {
  const p = require.resolve(path);
  require.cache[p] = { id: p, filename: p, loaded: true, exports } as unknown as NodeModule;
};

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const table = (n: string) => (db[n] ??= []);
let seq = 0;

const matches = (row: Row, where: Row = {}): boolean =>
  Object.entries(where).every(([k, v]) => {
    if (v && typeof v === "object" && !(v instanceof Date)) {
      if ("in" in v) return v.in.includes(row[k]);
      if ("not" in v) return row[k] !== v.not;
    }
    return row[k] === v;
  });

function model(name: string) {
  const t = () => table(name);
  const create = (data: Row) => {
    const row = { id: data.id ?? `${name}_${++seq}`, ...data };
    t().push(row);
    return row;
  };
  const remove = (where: Row) => {
    const gone = t().filter((r) => matches(r, where));
    db[name] = t().filter((r) => !matches(r, where));
    if (name === "project") db.task = table("task").filter((x) => !gone.some((p) => p.id === x.projectId));
    if (name === "workspace") {
      for (const w of gone) {
        db.workspaceMember = table("workspaceMember").filter((m) => m.workspaceId !== w.id);
        const items = table("emailScanItem").filter((i) => i.workspaceId === w.id).map((i) => i.id);
        db.emailScanItem = table("emailScanItem").filter((i) => i.workspaceId !== w.id);
        db.emailProposal = table("emailProposal").filter((p) => !items.includes(p.itemId));
      }
    }
    return gone;
  };
  return {
    create: async ({ data }: Row) => create(data),
    createMany: async ({ data }: Row) => ({ count: data.map(create).length }),
    findMany: async ({ where }: Row = {}) => t().filter((r) => matches(r, where)),
    findFirst: async ({ where }: Row = {}) => t().find((r) => matches(r, where)) ?? null,
    findUnique: async ({ where }: Row) => t().find((r) => matches(r, where)) ?? null,
    update: async ({ where, data }: Row) => Object.assign(t().find((r) => matches(r, where))!, data),
    delete: async ({ where }: Row) => remove(where)[0],
    deleteMany: async ({ where }: Row) => ({ count: remove(where).length }),
  };
}

const { prisma } = require("@/lib/prisma");
for (const n of [
  "workspaceMember", "workspace", "team", "project", "contact", "task", "emailScanItem", "emailProposal", "notification", "user",
  "decision", "objective", "strategicBet", "risk", "automationRule", "document", "aiConversation", "memory", "commitment",
]) {
  Object.defineProperty(prisma, n, { value: model(n), configurable: true, writable: true });
}
Object.defineProperty(prisma, "$transaction", { value: async (fn: any) => fn(prisma), configurable: true, writable: true });

mock("@/lib/workspace", {
  setActiveWorkspaceTx: async (_tx: unknown, userId: string, workspaceId: string) => {
    if (!table("workspaceMember").some((m) => m.userId === userId && m.workspaceId === workspaceId)) return null;
    table("user").find((u) => u.id === userId)!.activeWorkspaceId = workspaceId;
    return { workspaceId };
  },
});

const { demoData, createDemoWorkspace, deleteDemoWorkspace, findDemoWorkspace, isDemoWorkspace } = require("@/lib/demo");

(async () => {
  const now = new Date("2026-12-17T10:00:00.000Z");
  const data = demoData(now);
  assert.equal(data.projects.length, 3, "one sample project per segment");
  const addresses = [...data.contacts.map((c: any) => c.email), ...data.emails.map((e: any) => e.fromEmail)];
  assert.ok(addresses.every((a: string) => a.endsWith("@example.com")), "sample data uses example.com only");
  assert.ok(data.emails.length >= 3 && data.emails.some((e: any) => e.reply), "sample emails include reply drafts");

  table("user").push({ id: "u1", activeWorkspaceId: "real" }, { id: "u2", activeWorkspaceId: "other" });
  table("workspace").push({ id: "real", isDemo: false, teamId: "t_real" }, { id: "other", isDemo: false, teamId: "t_other" });
  table("team").push({ id: "t_real" }, { id: "t_other" });
  table("workspaceMember").push(
    { workspaceId: "real", userId: "u1", role: "OWNER", joinedAt: new Date(0) },
    { workspaceId: "other", userId: "u2", role: "OWNER", joinedAt: new Date(0) }
  );
  table("project").push({ id: "p_real", workspaceId: "real", ownerId: "u1", title: "My store" });
  table("task").push({ id: "t_real_1", projectId: "p_real", title: "Real task" });
  table("contact").push({ id: "c_real", workspaceId: "real", ownerId: "u1", name: "Real client" });
  table("notification").push({ id: "n_real", userId: "u1", workspaceId: "real" });

  assert.equal(await findDemoWorkspace("u1"), null);
  assert.equal(await deleteDemoWorkspace("u1"), false, "nothing to delete without a demo workspace");
  assert.ok(table("workspace").some((w) => w.id === "real"), "a real workspace is never deleted");

  const first = await createDemoWorkspace("u1", now);
  assert.equal(first.created, true);
  const demoId = first.workspaceId;
  assert.notEqual(demoId, "real");
  assert.equal(await isDemoWorkspace(demoId), true);
  assert.equal(await isDemoWorkspace("real"), false);
  assert.equal(table("user").find((u) => u.id === "u1")!.activeWorkspaceId, demoId, "switches into the demo workspace");

  const demoProjects = table("project").filter((p) => p.workspaceId === demoId);
  assert.equal(demoProjects.length, 3);
  assert.ok(table("task").filter((t) => demoProjects.some((p) => p.id === t.projectId)).length > 0);
  const items = table("emailScanItem");
  assert.ok(items.length > 0 && items.every((i) => i.workspaceId === demoId && i.provider === "demo"), "sample email lives only in the demo workspace");
  assert.ok(table("emailProposal").every((p) => items.some((i) => i.id === p.itemId)));
  const linked = table("emailProposal").filter((p) => p.projectId);
  assert.ok(linked.every((p) => demoProjects.some((d) => d.id === p.projectId)), "proposals point at demo projects only");
  assert.equal(table("project").filter((p) => p.workspaceId === "real").length, 1, "the real workspace gets nothing new");
  assert.equal(table("contact").filter((c) => c.workspaceId === "real").length, 1);
  assert.equal(table("notification").filter((n) => n.workspaceId === "real").length, 1);

  const again = await createDemoWorkspace("u1", now);
  assert.deepEqual(again, { workspaceId: demoId, created: false }, "a second click reopens the same demo");
  assert.equal(table("workspace").filter((w) => w.isDemo).length, 1);

  assert.equal(await findDemoWorkspace("u2"), null, "another user never sees my demo workspace");
  assert.equal(await deleteDemoWorkspace("u2"), false, "another user can't delete my demo workspace");
  assert.ok(table("workspace").some((w) => w.id === demoId));

  assert.equal(await deleteDemoWorkspace("u1"), true);
  assert.equal(table("user").find((u) => u.id === "u1")!.activeWorkspaceId, "real", "back to the real workspace");
  assert.ok(!table("workspace").some((w) => w.id === demoId), "demo workspace gone");
  assert.equal(table("project").filter((p) => p.workspaceId === demoId).length, 0);
  assert.equal(table("contact").filter((c) => c.workspaceId === demoId).length, 0);
  assert.equal(table("notification").filter((n) => n.workspaceId === demoId).length, 0);
  assert.equal(table("emailScanItem").length, 0);
  assert.equal(table("emailProposal").length, 0);
  assert.deepEqual(table("project").map((p) => p.id), ["p_real"], "real project kept");
  assert.deepEqual(table("task").map((t) => t.id), ["t_real_1"], "real task kept");
  assert.deepEqual(table("contact").map((c) => c.id), ["c_real"]);
  assert.deepEqual(table("notification").map((n) => n.id), ["n_real"]);
  assert.deepEqual(table("team").map((t) => t.id), ["t_real", "t_other"], "demo team removed, others kept");

  console.log("demo-workspace: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
