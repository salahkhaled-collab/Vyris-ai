// src/lib/bots-server.ts
// Who can see and use a bot: its owner, or anyone in the workspace when shared.
import type { Scope } from "@/lib/ai/scope";
import { prisma } from "@/lib/prisma";
import { workspaceMembersWhere } from "@/lib/workspace";

export function botAccessWhere(scope: Scope) {
  // A shared bot stops working when its owner leaves the workspace (nobody could edit or delete it).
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
} as const;

/** A bot the caller may use, or null. */
export function loadUsableBot(scope: Scope, id: string) {
  return prisma.bot.findFirst({ where: { id, ...botAccessWhere(scope) }, select: { id: true, name: true, instructions: true, areas: true } });
}
