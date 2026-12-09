import { prisma } from "@/lib/prisma";
import type { Scope } from "@/lib/ai/scope";

export async function getMemories(scope: Scope) {
  return prisma.memory.findMany({
    where: { userId: scope.userId, workspaceId: scope.workspaceId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}

export async function saveMemory(scope: Scope, content: string) {
  return prisma.memory.create({ data: { userId: scope.userId, workspaceId: scope.workspaceId, content } });
}
