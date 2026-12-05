// src/lib/spaces/access.ts
// Who may see a card in a project space: one rule for positions and connections.
import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { taskAccessWhere } from "@/lib/task-access";
import { docAccessWhere } from "@/lib/docs";
import type { SpaceKind } from "./layout";

/** The project, if the caller can see it. */
export function visibleProject(scope: Scope, projectId: string) {
  return prisma.project.findFirst({ where: { id: projectId, ...scopeFilter(scope) }, select: { id: true } });
}

/** True when the card is a task, file or shared doc of this project that the caller can see. */
export async function cardVisible(scope: Scope, projectId: string, kind: SpaceKind, refId: string): Promise<boolean> {
  const found =
    kind === "TASK"
      ? await prisma.task.findFirst({ where: { id: refId, projectId, ...taskAccessWhere(scope) }, select: { id: true } })
      : kind === "FILE"
        ? await prisma.document.findFirst({ where: { id: refId, projectId, ...scopeFilter(scope) }, select: { id: true } })
        : await prisma.doc.findFirst({ where: { id: refId, projectId, visibility: "PROJECT", ...docAccessWhere(scope) }, select: { id: true } });
  return !!found;
}
