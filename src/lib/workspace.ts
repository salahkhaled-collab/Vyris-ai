import type { Prisma, WorkspaceMode, WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export interface ActiveWorkspace {
  workspaceId: string;
  name: string;
  mode: WorkspaceMode;
  isTeam: boolean;
  teamId: string | null;
  role: WorkspaceRole;
}

export const WORKSPACE_NAME_MAX = 80;

type Tx = Prisma.TransactionClient;

export function personalWorkspaceName(userName: string | null | undefined): string {
  const name = (userName ?? "").trim();
  return name ? `${name}'s workspace` : "My workspace";
}

export function cleanWorkspaceName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name || name.length > WORKSPACE_NAME_MAX) return null;
  return name;
}

export function isWorkspaceMode(value: unknown): value is WorkspaceMode {
  return value === "WORK" || value === "STUDENT";
}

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

export async function setActiveWorkspaceTx(tx: Tx, userId: string, workspaceId: string) {
  const member = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { workspace: true },
  });
  if (!member) return null;
  const w = member.workspace;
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

export async function getActiveWorkspace(userId: string): Promise<ActiveWorkspace> {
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
    return run();
  }
}

export function workspaceMembersWhere(workspaceId: string) {
  return { workspaceMemberships: { some: { workspaceId } } };
}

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

export function levelForRole(role: WorkspaceRole): "ADMIN" | "MEMBER" {
  return isWorkspaceAdmin(role) ? "ADMIN" : "MEMBER";
}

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
  }, { maxWait: 10_000, timeout: 30_000 });
}
