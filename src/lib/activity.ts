import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";

export type ActivityVerb = "created" | "completed" | "reopened" | "status" | "assigned" | "commented" | "shared" | "uploaded" | "deleted" | "edited";
export type ActivityTarget = "TASK" | "PROJECT" | "FILE" | "COMMENT" | "DOC";

export const SUMMARY_MAX = 140;

export async function logActivity(
  scope: Scope,
  e: { verb: ActivityVerb; targetKind: ActivityTarget; targetId: string; projectId: string | null; summary: string }
): Promise<void> {
  try {
    await prisma.activityEvent.create({
      data: {
        workspaceId: scope.workspaceId,
        actorId: scope.userId,
        projectId: e.projectId,
        verb: e.verb,
        targetKind: e.targetKind,
        targetId: e.targetId,
        summary: e.summary.replace(/\s+/g, " ").trim().slice(0, SUMMARY_MAX),
      },
    });
  } catch (err) {
    console.error("[activity] could not log", e.verb, e.targetKind, err);
  }
}

export function activityWhere(scope: Scope, projectId?: string) {
  if (projectId) return { workspaceId: scope.workspaceId, projectId, project: scopeFilter(scope) };
  return {
    workspaceId: scope.workspaceId,
    OR: [{ project: scopeFilter(scope) }, { projectId: null, actorId: scope.userId }],
  };
}
