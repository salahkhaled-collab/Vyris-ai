// Workspaces (ADR 0001): the access rules, and isolation on real route
// handlers. No database: Prisma is stubbed, and tests/preload.ts puts every
// test user in workspace "ws_test" (a team workspace when the user stub has a
// teamId).
import assert from "node:assert/strict";
let me: any = { id: "u1", email: "u1@x.co", name: "Salah" };
const naPath = require.resolve("next-auth");
require.cache[naPath] = { id: naPath, filename: naPath, loaded: true, exports: { getServerSession: async () => (me ? { user: me } : null) } } as unknown as NodeModule;
const { prisma } = require("@/lib/prisma");
const D = (n: string, v: any) => Object.defineProperty(prisma, n, { value: v, configurable: true, writable: true });

let myTeam: string | null = null;
D("user", { findUnique: async () => ({ id: me?.id, teamId: myTeam, name: "Salah", timeZone: "UTC" }), findFirst: async () => null });

const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }
const req = (body: unknown) => ({ json: async () => body }) as any;

(async () => {
  console.error = () => {};
  const { scopeFilter, canSeeRecord, ownedFilter } = require("@/lib/ai/scope");
  const { taskAccessWhere, taskManageWhere } = require("@/lib/task-access");
  const W = require("@/lib/workspace");
  const { navigationFor, navigation } = require("@/lib/navigation");

  const personal = { userId: "u1", workspaceId: "wsA", teamId: null };
  const team = { userId: "u1", workspaceId: "wsB", teamId: "tB" };

  await check("scope: always limited to the active workspace", () => {
    assert.deepEqual(scopeFilter(personal), { workspaceId: "wsA", OR: [{ ownerId: "u1" }] });
    assert.deepEqual(scopeFilter(team), { workspaceId: "wsB", OR: [{ ownerId: "u1" }, { teamId: "tB" }] });
    assert.deepEqual(ownedFilter(team), { workspaceId: "wsB", ownerId: "u1" });
    assert.deepEqual(ownedFilter(team, "userId"), { workspaceId: "wsB", userId: "u1" });
    assert.equal(taskAccessWhere(team).project.workspaceId, "wsB");
    assert.equal(taskManageWhere(team).project.workspaceId, "wsB");
  });

  await check("one record: other workspace is never visible, even your own", () => {
    assert.equal(canSeeRecord({ ownerId: "u1", teamId: null, workspaceId: "wsA" }, personal), true);
    assert.equal(canSeeRecord({ ownerId: "u1", teamId: null, workspaceId: "wsB" }, personal), false, "my record, other workspace");
    assert.equal(canSeeRecord({ ownerId: "u2", teamId: "tB", workspaceId: "wsB" }, team), true, "shared with my team");
    assert.equal(canSeeRecord({ ownerId: "u2", teamId: null, workspaceId: "wsB" }, team), false, "teammate's private record");
    assert.equal(canSeeRecord({ ownerId: "u2", teamId: "tB", workspaceId: "wsA" }, team), false, "team marker but wrong workspace");
    assert.equal(canSeeRecord({ ownerId: "u2", teamId: null, workspaceId: null }, personal), false, "not yet backfilled");
  });

  await check("names, modes and levels", () => {
    assert.equal(W.personalWorkspaceName("Salah"), "Salah's workspace");
    assert.equal(W.personalWorkspaceName("  "), "My workspace");
    assert.equal(W.cleanWorkspaceName("  Acme   client  "), "Acme client");
    assert.equal(W.cleanWorkspaceName(""), null);
    assert.equal(W.cleanWorkspaceName("x".repeat(81)), null);
    assert.equal(W.cleanWorkspaceName(42), null);
    assert.equal(W.isWorkspaceMode("STUDENT"), true);
    assert.equal(W.isWorkspaceMode("student"), false);
    assert.equal(W.levelForRole("OWNER"), "ADMIN");
    assert.equal(W.levelForRole("MEMBER"), "MEMBER");
  });

  await check("menus: Work is exactly the original; Student is the basic shell", () => {
    assert.equal(navigationFor("WORK"), navigation);
    assert.equal(navigationFor(null), navigation, "while loading, show the original");
    const student = navigationFor("STUDENT").flatMap((g: any) => g.items.map((i: any) => i.href));
    assert.deepEqual(student, ["/dashboard", "/projects", "/calendar", "/documents", "/automation"]);
  });

  // ── Route isolation ──────────────────────────────────────────────────────
  let lastWhere: any = null; let created: any = null;
  const projectStub = {
    findMany: async (a: any) => { lastWhere = a.where; return []; },
    create: async (a: any) => { created = a.data; return { id: "p1", ...a.data, tasks: [] }; },
  };
  D("project", projectStub);

  await check("projects list asks only for the active workspace", async () => {
    myTeam = "t1";
    const { GET } = require("@/app/api/projects/route");
    await GET();
    assert.equal(lastWhere.workspaceId, "ws_test");
    assert.deepEqual(lastWhere.OR, [{ ownerId: "u1" }, { teamId: "t1" }]);
  });

  await check("create: workspace and team come from the server, not the request", async () => {
    const { POST } = require("@/app/api/projects/route");
    myTeam = null;
    await POST(req({ title: "X", shareWithTeam: true, workspaceId: "someone-elses", teamId: "evil" }));
    assert.equal(created.workspaceId, "ws_test");
    assert.equal(created.teamId, null, "personal workspace: nothing gets shared");
    myTeam = "t1";
    await POST(req({ title: "Y", shareWithTeam: true, workspaceId: "someone-elses", teamId: "evil" }));
    assert.equal(created.workspaceId, "ws_test");
    assert.equal(created.teamId, "t1");
  });

  await check("a decision in another workspace can't be read or changed", async () => {
    D("decision", {
      findUnique: async () => ({ id: "d1", ownerId: "u1", teamId: null, workspaceId: "other", options: [] }),
      update: async () => { throw new Error("must not update"); },
    });
    const { PATCH } = require("@/app/api/decisions/[id]/route");
    const res = await PATCH(req({ status: "DECIDED" }), { params: { id: "d1" } });
    assert.equal(res.status, 403);
  });

  await check("switching to a workspace you're not in is refused", async () => {
    D("$transaction", async (fn: any) => fn({ workspaceMember: { findUnique: async () => null }, user: { findUnique: async () => null, update: async () => { throw new Error("must not update"); } } }));
    const { POST } = require("@/app/api/workspaces/switch/route");
    const res = await POST(req({ workspaceId: "not-mine" }));
    assert.equal(res.status, 404);
    const bad = await POST(req({ workspaceId: 7 }));
    assert.equal(bad.status, 400);
  });

  await check("sharing only works on a record in the active workspace", async () => {
    myTeam = "t1";
    D("risk", { findUnique: async () => ({ ownerId: "u1", workspaceId: "other" }), update: async () => { throw new Error("must not share"); } });
    const { setSharing } = require("@/lib/sharing");
    const r = await setSharing("risk", "r1", "u1", true);
    assert.equal(r.ok, false); assert.equal(r.status, 404);
  });

  await check("creating a workspace: name and mode are checked", async () => {
    const { POST } = require("@/app/api/workspaces/route");
    assert.equal((await POST(req({ name: "", mode: "WORK" }))).status, 400);
    assert.equal((await POST(req({ name: "Uni", mode: "SCHOOL" }))).status, 400);
  });

  await check("APIs need a session", async () => {
    me = null;
    assert.equal((await require("@/app/api/workspaces/route").GET()).status, 401);
    assert.equal((await require("@/app/api/workspaces/switch/route").POST(req({ workspaceId: "x" }))).status, 401);
    me = { id: "u1", email: "u1@x.co", name: "Salah" };
  });

  console.log(results.join("\n")); console.log(fails ? `workspaces-test: ${fails} FAILED` : "workspaces-test: all passed"); process.exit(fails ? 1 : 0);
})();
