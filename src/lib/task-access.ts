import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { getActiveWorkspace, workspaceMembersWhere } from "@/lib/workspace";

export function taskAccessWhere(scope: Scope) {
  return {
    project: { workspaceId: scope.workspaceId },
    OR: [
      { ownerId: scope.userId },
      { assigneeId: scope.userId },
      { project: scopeFilter(scope) },
    ],
  };
}

export function taskManageWhere(scope: Scope) {
  return {
    project: { workspaceId: scope.workspaceId },
    OR: [{ ownerId: scope.userId }, { project: scopeFilter(scope) }],
  };
}

export async function getScope(userId: string): Promise<Scope> {
  const ws = await getActiveWorkspace(userId);
  return { userId, workspaceId: ws.workspaceId, teamId: ws.teamId, role: ws.role };
}

export async function getScopeForWorkspace(userId: string, workspaceId: string | null): Promise<Scope | null> {
  if (!workspaceId) return getScope(userId);
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { workspace: { select: { isTeam: true, teamId: true } } },
  });
  if (!member) return null;
  return { userId, workspaceId, teamId: member.workspace.isTeam ? member.workspace.teamId : null };
}

export async function isValidAssignee(scope: Scope, assigneeId: string) {
  if (assigneeId === scope.userId) return true;
  if (!scope.teamId) return false;
  const assignee = await prisma.user.findFirst({
    where: { id: assigneeId, ...workspaceMembersWhere(scope.workspaceId) },
    select: { id: true },
  });
  return !!assignee;
}
