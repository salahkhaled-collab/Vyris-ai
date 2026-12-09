// src/lib/bots-server.ts
// Who can see and use a bot: its owner, or anyone in the workspace when shared.
import type { Scope } from "@/lib/ai/scope";
import { prisma } from "@/lib/prisma";

export function botAccessWhere(scope: Scope) {
  return { workspaceId: scope.workspaceId, OR: [{ ownerId: scope.userId }, { shared: true }] };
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
} as const;

/** A bot the caller may use, or null. */
export function loadUsableBot(scope: Scope, id: string) {
  return prisma.bot.findFirst({ where: { id, ...botAccessWhere(scope) }, select: { id: true, name: true, instructions: true, areas: true } });
}
