import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { taskAccessWhere } from "@/lib/task-access";
import { docAccessWhere } from "@/lib/docs";
import type { SpaceKind } from "./layout";

export function visibleProject(scope: Scope, projectId: string) {
  return prisma.project.findFirst({ where: { id: projectId, ...scopeFilter(scope) }, select: { id: true } });
}

export async function cardVisible(scope: Scope, projectId: string, kind: SpaceKind, refId: string): Promise<boolean> {
  const found =
    kind === "TASK"
      ? await prisma.task.findFirst({ where: { id: refId, projectId, ...taskAccessWhere(scope) }, select: { id: true } })
      : kind === "FILE"
        ? await prisma.document.findFirst({ where: { id: refId, projectId, ...scopeFilter(scope) }, select: { id: true } })
        : await prisma.doc.findFirst({ where: { id: refId, projectId, visibility: "PROJECT", ...docAccessWhere(scope) }, select: { id: true } });
  return !!found;
}
