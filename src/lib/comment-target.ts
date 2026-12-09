import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { taskAccessWhere } from "@/lib/task-access";
import { docAccessWhere, docEventProject } from "@/lib/docs";
import type { CommentTargetKind } from "@/lib/comments";

export async function targetProject(scope: Scope, kind: CommentTargetKind, id: string): Promise<{ projectId: string | null } | null> {
  if (kind === "TASK") {
    const t = await prisma.task.findFirst({ where: { id, ...taskAccessWhere(scope) }, select: { projectId: true } });
    return t ? { projectId: t.projectId } : null;
  }
  if (kind === "DOC") {
    const d = await prisma.doc.findFirst({ where: { id, ...docAccessWhere(scope) }, select: { visibility: true, projectId: true } });
    return d ? { projectId: docEventProject(d) } : null;
  }
  const p = await prisma.project.findFirst({ where: { id, ...scopeFilter(scope) }, select: { id: true } });
  return p ? { projectId: p.id } : null;
}
