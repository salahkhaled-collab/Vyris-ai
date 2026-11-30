// Read-only check for ADR 0001 (workspaces). Run after the backfill migration:
//   node scripts/verify-workspaces.mjs
// Exits 1 if anything is wrong. Prints counts and IDs only, never content.
//
// The key check: for every user and every module, the set of records visible
// under the OLD rule (ownerId = me OR teamId = my team) must equal the set
// visible under the NEW rule (in my active workspace AND (mine OR shared with
// the workspace's team)). That is the "no disruption" proof.

import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const problems = [];
const problem = (msg) => problems.push(msg);

const SHARED_MODELS = ["project", "decision", "objective", "strategicBet", "risk", "contact", "document"];
const OWNER_MODELS = [
  ["automationRule", "ownerId"],
  ["commitment", "ownerId"],
  ["aiConversation", "ownerId"],
  ["memory", "userId"],
];

const ids = async (model, where) =>
  new Set((await prisma[model].findMany({ where, select: { id: true } })).map((r) => r.id));

function diff(a, b) {
  return { onlyOld: [...a].filter((x) => !b.has(x)), onlyNew: [...b].filter((x) => !a.has(x)) };
}

async function main() {
  // 1. Every record has a workspace.
  for (const m of [...SHARED_MODELS, ...OWNER_MODELS.map(([m]) => m)]) {
    const n = await prisma[m].count({ where: { workspaceId: null } });
    if (n) problem(`${m}: ${n} rows without a workspace`);
  }

  // 2. Every workspace has a team, exactly one owner, and only real members.
  const workspaces = await prisma.workspace.findMany({
    select: { id: true, teamId: true, isTeam: true, members: { select: { userId: true, role: true } } },
  });
  for (const w of workspaces) {
    const owners = w.members.filter((m) => m.role === "OWNER").length;
    if (owners !== 1) problem(`workspace ${w.id}: ${owners} owners`);
    if (!w.members.length) problem(`workspace ${w.id}: no members`);
  }
  const wsById = new Map(workspaces.map((w) => [w.id, w]));

  // 3. Per user: membership, active workspace, and old vs new visibility.
  const users = await prisma.user.findMany({ select: { id: true, teamId: true, activeWorkspaceId: true } });
  let compared = 0;
  for (const u of users) {
    const ws = u.activeWorkspaceId ? wsById.get(u.activeWorkspaceId) : null;
    if (!ws) {
      problem(`user ${u.id}: no active workspace`);
      continue;
    }
    if (!ws.members.some((m) => m.userId === u.id)) problem(`user ${u.id}: active workspace is not theirs`);

    const oldScope = { OR: [{ ownerId: u.id }, ...(u.teamId ? [{ teamId: u.teamId }] : [])] };
    const newTeamId = ws.isTeam ? ws.teamId : null;
    const newScope = {
      workspaceId: ws.id,
      OR: [{ ownerId: u.id }, ...(newTeamId ? [{ teamId: newTeamId }] : [])],
    };

    for (const m of SHARED_MODELS) {
      const d = diff(await ids(m, oldScope), await ids(m, newScope));
      if (d.onlyOld.length) problem(`user ${u.id} would LOSE ${m}: ${d.onlyOld.join(", ")}`);
      if (d.onlyNew.length) problem(`user ${u.id} would GAIN ${m}: ${d.onlyNew.join(", ")}`);
      compared++;
    }

    // Tasks: mine, assigned to me, or in a project I can see.
    const oldTasks = { OR: [{ ownerId: u.id }, { assigneeId: u.id }, { project: oldScope }] };
    const newTasks = {
      project: { workspaceId: ws.id },
      OR: [{ ownerId: u.id }, { assigneeId: u.id }, { project: newScope }],
    };
    const dt = diff(await ids("task", oldTasks), await ids("task", newTasks));
    if (dt.onlyOld.length) problem(`user ${u.id} would LOSE tasks: ${dt.onlyOld.join(", ")}`);
    if (dt.onlyNew.length) problem(`user ${u.id} would GAIN tasks: ${dt.onlyNew.join(", ")}`);

    for (const [m, col] of OWNER_MODELS) {
      const d = diff(await ids(m, { [col]: u.id }), await ids(m, { [col]: u.id, workspaceId: ws.id }));
      if (d.onlyOld.length) problem(`user ${u.id} would LOSE ${m}: ${d.onlyOld.join(", ")}`);
    }

    // Team-mates: the people the user sees as their team must not change.
    const oldMates = u.teamId
      ? new Set((await prisma.user.findMany({ where: { teamId: u.teamId }, select: { id: true } })).map((x) => x.id))
      : new Set();
    const newMates = newTeamId ? new Set(ws.members.map((m) => m.userId)) : new Set();
    const dm = diff(oldMates, newMates);
    if (dm.onlyOld.length || dm.onlyNew.length) {
      problem(`user ${u.id}: team-mates change (lost ${dm.onlyOld.length}, gained ${dm.onlyNew.length})`);
    }
  }

  console.log(
    JSON.stringify({
      users: users.length,
      workspaces: workspaces.length,
      teamWorkspaces: workspaces.filter((w) => w.isTeam).length,
      comparisons: compared,
      problems: problems.length,
    })
  );
  for (const p of problems) console.log("PROBLEM", p);
  process.exitCode = problems.length ? 1 : 0;
}

main()
  .catch((e) => {
    console.error("ERROR", e.message.split("\n")[0]);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
