import type { Scope } from "@/lib/ai/scope";
import { prisma } from "@/lib/prisma";
import { workspaceMembersWhere } from "@/lib/workspace";

export function botAccessWhere(scope: Scope) {
  return { workspaceId: scope.workspaceId, OR: [{ ownerId: scope.userId }, { shared: true, owner: workspaceMembersWhere(scope.workspaceId) }] };
}

export const botSelect = {
  id: true,
  name: true,
  description: true,
  instructions: true,
  areas: true,
  shared: true,
  template: true,
  ownerId: true,
  owner: { select: { name: true } },
  updatedAt: true,
  scheduleKind: true,
  scheduleHour: true,
  scheduleDay: true,
  scheduleTask: true,
  lastRunAt: true,
  paused: true,
} as const;

export function loadUsableBot(scope: Scope, id: string) {
  return prisma.bot.findFirst({ where: { id, ...botAccessWhere(scope) }, select: { id: true, name: true, instructions: true, areas: true, template: true } });
}
