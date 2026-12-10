import assert from "node:assert/strict";
import { groupHits, normalizeSearchQuery, SEARCH_TAKE, type SearchHit } from "@/lib/search";
import { scopeFilter } from "@/lib/ai/scope";
import { taskAccessWhere } from "@/lib/task-access";
import { docAccessWhere } from "@/lib/docs";
import { ownWhere } from "@/lib/study-server";

assert.equal(normalizeSearchQuery("  acme  "), "acme");
assert.equal(normalizeSearchQuery("a"), null, "min 2 chars");
assert.equal(normalizeSearchQuery("   "), null);
assert.equal(normalizeSearchQuery(null), null);
assert.equal(normalizeSearchQuery("big   launch\tplan"), "big launch plan");
assert.equal(normalizeSearchQuery("x".repeat(300))!.length, 100, "capped at 100");

const hit = (group: SearchHit["group"], id: string): SearchHit => ({ id, title: id, href: `/${id}`, group });
const grouped = groupHits([hit("Contacts", "c1"), hit("Tasks", "t1"), hit("Projects", "p1"), hit("Tasks", "t2"), hit("Whiteboards", "b1"), hit("Docs", "d1")]);
assert.deepEqual(grouped.map((g) => g.group), ["Projects", "Tasks", "Docs", "Whiteboards", "Contacts"], "fixed order, empty groups dropped");
assert.deepEqual(grouped[1].hits.map((h) => h.id), ["t1", "t2"]);
assert.equal(groupHits(Array.from({ length: 9 }, (_, i) => hit("Docs", `d${i}`)))[0].hits.length, SEARCH_TAKE);
assert.deepEqual(groupHits([]), []);

let me: any = { id: "u1" };
const naPath = require.resolve("next-auth");
require.cache[naPath] = { id: naPath, filename: naPath, loaded: true, exports: { getServerSession: async () => (me ? { user: me } : null) } } as unknown as NodeModule;
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });
D("user", { findUnique: async () => ({ id: "u1", teamId: "team1" }), findFirst: async () => null });
const seen: Record<string, any> = {};
const model = (name: string, rows: any[]) => D(name, { findMany: async (a: any) => { seen[name] = a; return rows; } });
model("project", [{ id: "p1", title: "Acme launch" }]);
model("task", [{ id: "t1", title: "Acme deck", project: { title: "Acme launch" } }]);
model("doc", [{ id: "d1", title: "Acme notes", kind: "DOC" }, { id: "b1", title: "Acme map", kind: "BOARD" }]);
model("contact", [{ id: "c1", name: "Acme CEO", company: "Acme" }]);
model("decision", [{ id: "x1", title: "Acme pricing", status: "OPEN" }]);
model("assignment", [{ id: "a1", title: "Acme essay", course: { name: "Biz" } }]);

const { GET } = require("@/app/api/search/route");
const call = (q: string) => GET({ nextUrl: new URL(`http://x/api/search?q=${encodeURIComponent(q)}`) } as any);

(async () => {
  me = null;
  assert.equal((await call("acme")).status, 401, "needs a session");
  me = { id: "u1" };

  const short = await (await call("a")).json();
  assert.deepEqual(short.hits, []);
  assert.equal(Object.keys(seen).length, 0, "no queries for short input");

  const res = await call("ACME");
  assert.equal(res.status, 200);
  const { hits } = await res.json();
  assert.deepEqual(
    hits.map((h: SearchHit) => [h.group, h.href]),
    [
      ["Projects", "/projects#project-p1"],
      ["Tasks", "/tasks?task=t1"],
      ["Docs", "/docs/d1"],
      ["Whiteboards", "/docs/b1"],
      ["Contacts", "/contacts"],
      ["Decisions", "/decisions"],
      ["Assignments", "/study"],
    ]
  );

  const scope = { userId: "u1", workspaceId: "ws_test", teamId: "team1", role: "OWNER" as const };
  const has = { contains: "ACME", mode: "insensitive" };
  assert.deepEqual(seen.project.where, { ...scopeFilter(scope), title: has });
  assert.deepEqual(seen.task.where, { ...taskAccessWhere(scope), title: has });
  assert.deepEqual(seen.doc.where, { AND: [docAccessWhere(scope), { title: has }] });
  assert.deepEqual(seen.contact.where, { ...scopeFilter(scope), name: has });
  assert.deepEqual(seen.decision.where, { ...scopeFilter(scope), title: has });
  assert.deepEqual(seen.assignment.where.userId, ownWhere(scope).userId);
  assert.deepEqual(seen.assignment.where.workspaceId, ownWhere(scope).workspaceId);
  assert.ok(seen.assignment.where.OR.some((o: any) => o.doneAt === null), "same 30-day window as the list");
  for (const m of ["project", "task", "contact", "decision", "assignment"]) assert.equal(seen[m].take, SEARCH_TAKE);

  console.log("search: ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
