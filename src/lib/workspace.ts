// src/lib/workspace.ts
//
// Workspaces (ADR 0001, docs/decisions/0001-workspaces.md). Server-only.
//
// Every request works inside the user's ACTIVE workspace. The workspace always
// comes from the database (via the signed-in user), never from the request.
//
// A personal workspace behaves exactly like a solo account did before: its
// scope has no team (teamId null), so nothing can be "shared" by accident.
// A team workspace's scope carries its team, which keeps the existing
// "teamId set = shared with the team" meaning on every record.

import type { Prisma, WorkspaceMode, WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface ActiveWorkspace {
  workspaceId: string;
  name: string;
  mode: WorkspaceMode;
  isTeam: boolean;
  /** The workspace's team when it is a team workspace, else null. */
  teamId: string | null;
  role: WorkspaceRole;
}

export const WORKSPACE_NAME_MAX = 80;

type Tx = Prisma.TransactionClient;

/** "Salah's workspace", or "My workspace" when there's no name. */
export function personalWorkspaceName(userName: string | null | undefined): string {
  const name = (userName ?? "").trim();
  return name ? `${name}'s workspace` : "My workspace";
}

/** Clean a user-typed workspace name. Returns null when it's unusable. */
export function cleanWorkspaceName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name || name.length > WORKSPACE_NAME_MAX) return null;
  return name;
}

export function isWorkspaceMode(value: unknown): value is WorkspaceMode {
  return value === "WORK" || value === "STUDENT";
}

/** Admin-level rights in a workspace (invite, manage members). */
export function isWorkspaceAdmin(role: WorkspaceRole): boolean {
  return role === "OWNER" || role === "ADMIN";
}

function toActive(
  w: { id: string; name: string; mode: WorkspaceMode; isTeam: boolean; teamId: string },
  role: WorkspaceRole
): ActiveWorkspace {
  return {
    workspaceId: w.id,
    name: w.name,
    mode: w.mode,
    isTeam: w.isTeam,
    teamId: w.isTeam ? w.teamId : null,
    role,
  };
}

/**
 * Create a workspace with its team and make `userId` its OWNER.
 * Every workspace needs a Team row (ADR 0001); for a personal workspace it's
 * never used for sharing.
 */
export async function createWorkspaceTx(
  tx: Tx,
  input: { userId: string; name: string; mode: WorkspaceMode; isTeam: boolean }
) {
  const team = await tx.team.create({ data: { name: input.name } });
  return tx.workspace.create({
    data: {
      name: input.name,
      mode: input.mode,
      isTeam: input.isTeam,
      teamId: team.id,
      members: { create: { userId: input.userId, role: "OWNER" } },
    },
  });
}

/**
 * Point the user at a workspace they belong to, and refresh the cached
 * User.teamId / accessLevel / workspaceType so older code keeps working.
 * Returns null when they aren't a member.
 */
export async function setActiveWorkspaceTx(tx: Tx, userId: string, workspaceId: string) {
  const member = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { workspace: true },
  });
  if (!member) return null;
  const w = member.workspace;
  // A new account hasn't picked personal/team in onboarding yet; leave that
  // choice empty so onboarding looks exactly as it did.
  const current = await tx.user.findUnique({ where: { id: userId }, select: { workspaceType: true } });
  await tx.user.update({
    where: { id: userId },
    data: {
      activeWorkspaceId: w.id,
      teamId: w.isTeam ? w.teamId : null,
      accessLevel: isWorkspaceAdmin(member.role) ? "ADMIN" : "MEMBER",
      ...(current?.workspaceType || w.isTeam ? { workspaceType: w.isTeam ? "TEAM" : "PERSONAL" } : {}),
    },
  });
  return toActive(w, member.role);
}

/**
 * The user's active workspace, after checking they're still a member.
 * Falls back to another workspace they belong to, and creates a personal one
 * for an account that has none (new signups, or anyone the backfill missed).
 */
export async function getActiveWorkspace(userId: string): Promise<ActiveWorkspace> {
  // Test seam: the unit tests run without a database and set this in
  // tests/preload.ts. Nothing in the app sets it.
  const testResolver = (globalThis as { __vyrisTestWorkspace?: (id: string) => Promise<ActiveWorkspace> })
    .__vyrisTestWorkspace;
  if (testResolver) return testResolver(userId);

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      activeWorkspaceId: true,
      activeWorkspace: { select: { id: true, name: true, mode: true, isTeam: true, teamId: true } },
    },
  });
  if (!user) throw new Error("user_not_found");

  if (user.activeWorkspace) {
    const member = await prisma.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId: user.activeWorkspace.id, userId } },
      select: { role: true },
    });
    if (member) return toActive(user.activeWorkspace, member.role);
  }

  const fallback = await prisma.workspaceMember.findFirst({
    where: { userId },
    orderBy: { joinedAt: "asc" },
    select: { workspaceId: true },
  });
  const workspaceId = fallback?.workspaceId ?? (await ensurePersonalWorkspace(userId, user.name));
  const active = await prisma.$transaction((tx) => setActiveWorkspaceTx(tx, userId, workspaceId));
  if (!active) throw new Error("workspace_unavailable");
  return active;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

/**
 * The user's personal workspace, created if missing. Its ids are fixed per
 * user, so when a new account's first page fires several requests at once
 * they all land on the same workspace instead of making duplicates. No lock
 * and no long transaction: each step is an upsert, retried once if two
 * requests insert at the same moment. Returns the workspace id.
 */
export async function ensurePersonalWorkspace(userId: string, userName: string | null | undefined): Promise<string> {
  const teamId = `personal_${userId}`;
  const name = personalWorkspaceName(userName);
  const run = async () => {
    await prisma.team.upsert({ where: { id: teamId }, create: { id: teamId, name }, update: {} });
    const ws = await prisma.workspace.upsert({
      where: { teamId },
      create: { name, mode: "WORK", isTeam: false, teamId },
      update: {},
      select: { id: true },
    });
    await prisma.workspaceMember.upsert({
      where: { workspaceId_userId: { workspaceId: ws.id, userId } },
      create: { workspaceId: ws.id, userId, role: "OWNER" },
      update: {},
    });
    return ws.id;
  };
  try {
    return await run();
  } catch (err) {
    if (!isUniqueViolation(err)) throw err;
    return run(); // the other request won the insert; this time the upserts just find it
  }
}

/** Prisma `where` for the users who belong to a workspace. */
export function workspaceMembersWhere(workspaceId: string) {
  return { workspaceMemberships: { some: { workspaceId } } };
}

/** All workspaces the user belongs to, for the switcher. */
export async function listWorkspaces(userId: string) {
  const rows = await prisma.workspaceMember.findMany({
    where: { userId },
    orderBy: { joinedAt: "asc" },
    select: {
      role: true,
      workspace: { select: { id: true, name: true, mode: true, isTeam: true } },
    },
  });
  return rows.map((r) => ({ ...r.workspace, role: r.role }));
}

/** Old-style access level for a workspace role (the team UI still speaks ADMIN/MEMBER). */
export function levelForRole(role: WorkspaceRole): "ADMIN" | "MEMBER" {
  return isWorkspaceAdmin(role) ? "ADMIN" : "MEMBER";
}

/** Members of a workspace with their level there, for the team screens. */
export async function workspaceMembers(workspaceId: string) {
  const rows = await prisma.workspaceMember.findMany({
    where: { workspaceId },
    select: {
      role: true,
      user: { select: { id: true, name: true, email: true, image: true } },
    },
    orderBy: { user: { name: "asc" } },
  });
  return rows.map((r) => ({ ...r.user, role: r.role, accessLevel: levelForRole(r.role) }));
}

/**
 * Take someone out of a workspace without losing anything that was theirs.
 * Before workspaces, a removed teammate kept their PRIVATE records (only the
 * shared ones stayed with the team). To keep that, their private records,
 * rules, promises, chats and notes move to their personal workspace. Shared
 * records stay with the team, unless they were the last member, in which case
 * those come along too. Tasks they were assigned in other people's work are
 * unassigned. If this was their open workspace, they land in the personal one.
 */
export async function removeFromWorkspace(workspaceId: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { name: true, activeWorkspaceId: true } });
    if (!user) return;

    let personal = await tx.workspaceMember.findFirst({
      where: { userId, workspaceId: { not: workspaceId }, workspace: { isTeam: false } },
      orderBy: { joinedAt: "asc" },
      select: { workspaceId: true },
    });
    if (!personal) {
      const created = await createWorkspaceTx(tx, {
        userId,
        name: personalWorkspaceName(user.name),
        mode: "WORK",
        isTeam: false,
      });
      personal = { workspaceId: created.id };
    }
    const to = { workspaceId: personal.workspaceId };
    const mine = { workspaceId, ownerId: userId };
    // When others stay, only private records go with the person (shared ones
    // belong to the team). When they're the last one, nobody would be left to
    // see the shared ones, so everything of theirs goes, made private again.
    const othersRemain = (await tx.workspaceMember.count({ where: { workspaceId, userId: { not: userId } } })) > 0;
    const moving = othersRemain ? { ...mine, teamId: null } : mine;
    const moveTo = othersRemain ? to : { ...to, teamId: null };

    await tx.task.updateMany({
      where: { assigneeId: userId, ownerId: { not: userId }, project: { workspaceId } },
      data: { assigneeId: null },
    });
    await tx.project.updateMany({ where: moving, data: moveTo });
    await tx.decision.updateMany({ where: moving, data: moveTo });
    await tx.objective.updateMany({ where: moving, data: moveTo });
    await tx.strategicBet.updateMany({ where: moving, data: moveTo });
    await tx.risk.updateMany({ where: moving, data: moveTo });
    await tx.contact.updateMany({ where: moving, data: moveTo });
    await tx.document.updateMany({ where: moving, data: moveTo });
    await tx.automationRule.updateMany({ where: mine, data: to });
    await tx.commitment.updateMany({ where: mine, data: to });
    await tx.aiConversation.updateMany({ where: mine, data: to });
    await tx.memory.updateMany({ where: { workspaceId, userId }, data: to });

    await tx.workspaceMember.delete({ where: { workspaceId_userId: { workspaceId, userId } } });
    if (!user.activeWorkspaceId || user.activeWorkspaceId === workspaceId) {
      await setActiveWorkspaceTx(tx, userId, personal.workspaceId);
    }
    // About 15 small writes. All or nothing; allow time for slow connections.
  }, { maxWait: 10_000, timeout: 30_000 });
}
