import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { cardKey } from "@/lib/spaces/layout";
import { linksTouching } from "@/lib/spaces/links";
import { afterTaskStatusChange } from "@/lib/automation/engine";
import { parseTaskPatch } from "@/lib/task-input";
import { completedAtChange } from "@/lib/task-completion";
import { logActivity } from "@/lib/activity";
import {
  getScope,
  isValidAssignee,
  taskAccessWhere,
  taskManageWhere,
} from "@/lib/task-access";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const scope = await getScope(session.user.id);
  const task = await prisma.task.findFirst({
    where: { id: params.id, ...taskAccessWhere(scope) },
  });
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = parseTaskPatch(await req.json().catch(() => null));
  if ("error" in body) {
    return NextResponse.json(body, { status: 400 });
  }

  // Reassigning needs manage rights (owner, or the project is in your scope): being
  // the assignee lets you work the task, not hand it to someone else. Same rule as
  // the AI's assign_task tool.
  if (body.assigneeId !== undefined) {
    const canManage = await prisma.task.findFirst({
      where: { id: params.id, ...taskManageWhere(scope) },
      select: { id: true },
    });
    if (!canManage) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  // null clears the assignment (back to "the owner"); a string must be a valid assignee.
  if (typeof body.assigneeId === "string" && !(await isValidAssignee(scope, body.assigneeId))) {
    return NextResponse.json({ error: "invalid_assignee" }, { status: 400 });
  }

  // blockedReason only lives while the task is BLOCKED; leaving BLOCKED clears it.
  const effectiveStatus = body.status ?? task.status;
  let blockedReason: string | null | undefined;
  if (effectiveStatus !== "BLOCKED") {
    blockedReason = task.blockedReason ? null : undefined;
  } else if (body.blockedReason !== undefined) {
    blockedReason = body.blockedReason;
  }

  const completedAt = completedAtChange(task.status, effectiveStatus);
  const updated = await prisma.task.update({
    where: { id: params.id },
    data: {
      ...(completedAt !== undefined && { completedAt }),
      ...(body.title !== undefined && { title: body.title }),
      ...(body.status !== undefined && { status: body.status }),
      ...(body.dueDate !== undefined && { dueDate: body.dueDate }),
      ...(body.assigneeId !== undefined && { assigneeId: body.assigneeId }),
      ...(blockedReason !== undefined && { blockedReason }),
      ...(body.priority !== undefined && { priority: body.priority }),
    },
    include: { assignee: { select: { name: true } } },
  });

  // Automation rules (task blocked / done). Never throws; failures are logged on the rule.
  await afterTaskStatusChange(updated.id, task.status, updated.status);

  const event = { targetKind: "TASK" as const, targetId: updated.id, projectId: updated.projectId };
  if (updated.status !== task.status) {
    const verb = updated.status === "DONE" ? "completed" : task.status === "DONE" ? "reopened" : "status";
    const label = updated.status.replace("_", " ").toLowerCase();
    await logActivity(scope, { ...event, verb, summary: verb === "status" ? `${updated.title} → ${label}` : updated.title });
  }
  if (updated.assigneeId !== task.assigneeId) {
    const who = updated.assigneeId ? updated.assignee?.name || "a teammate" : "nobody";
    await logActivity(scope, { ...event, verb: "assigned", summary: `${updated.title} → ${who}` });
  }

  return NextResponse.json(updated);
}

// Status changes can run automation rules that send email.
export const maxDuration = 30;

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // Being assigned a task lets you work on it, not delete it.
  const scope = await getScope(session.user.id);
  const task = await prisma.task.findFirst({
    where: { id: params.id, ...taskManageWhere(scope) },
    select: { id: true, title: true, projectId: true },
  });
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // Comments point at tasks without a foreign key, so remove the task's (and its subtasks') comments with it.
  const subtaskIds = (await prisma.task.findMany({ where: { parentId: task.id }, select: { id: true } })).map((t) => t.id);
  await prisma.$transaction([
    prisma.comment.deleteMany({ where: { targetKind: "TASK", targetId: { in: [task.id, ...subtaskIds] } } }),
    // Space cards and connections point at tasks by key, without a foreign key.
    prisma.spaceItem.deleteMany({ where: { kind: "TASK", refId: { in: [task.id, ...subtaskIds] } } }),
    prisma.spaceLink.deleteMany({ where: linksTouching([task.id, ...subtaskIds].map((id) => cardKey("TASK", id))) }),
    prisma.task.delete({ where: { id: params.id } }),
  ]);
  await logActivity(scope, { verb: "deleted", targetKind: "TASK", targetId: task.id, projectId: task.projectId, summary: task.title });
  return NextResponse.json({ deleted: true });
}
