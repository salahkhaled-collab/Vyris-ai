// lib/task-access.ts
//
// One place that decides who can see/touch a task, built on the same
// scopeFilter the AI tools already use. A task is visible when its project is
// in the active workspace AND:
//   - you created it (ownerId), or
//   - it is assigned to you (assigneeId), or
//   - its project is yours or shared with your team.
//
// A personal workspace has no team and never sets an assignee, so this reduces
// to "tasks I own or whose project I own" in that workspace.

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

// Delete/manage rights: owner or project-level access, but NOT assignee-only.
export function taskManageWhere(scope: Scope) {
  return {
    project: { workspaceId: scope.workspaceId },
    OR: [{ ownerId: scope.userId }, { project: scopeFilter(scope) }],
  };
}

/** The caller's scope: their active workspace (membership checked) and its team. */
export async function getScope(userId: string): Promise<Scope> {
  const ws = await getActiveWorkspace(userId);
  return { userId, workspaceId: ws.workspaceId, teamId: ws.teamId, role: ws.role };
}

/**
 * The scope a background job should use for something that belongs to a
 * specific workspace (e.g. an automation rule), as long as the owner is still a
 * member. Returns null when they aren't, so the job skips it.
 */
export async function getScopeForWorkspace(userId: string, workspaceId: string | null): Promise<Scope | null> {
  if (!workspaceId) return getScope(userId);
  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { workspace: { select: { isTeam: true, teamId: true } } },
  });
  if (!member) return null;
  return { userId, workspaceId, teamId: member.workspace.isTeam ? member.workspace.teamId : null };
}

/**
 * An assignee must be the caller themselves, or a member of the caller's team
 * workspace. In a personal workspace you can only assign to yourself.
 */
export async function isValidAssignee(scope: Scope, assigneeId: string) {
  if (assigneeId === scope.userId) return true;
  if (!scope.teamId) return false;
  const assignee = await prisma.user.findFirst({
    where: { id: assigneeId, ...workspaceMembersWhere(scope.workspaceId) },
    select: { id: true },
  });
  return !!assignee;
}
