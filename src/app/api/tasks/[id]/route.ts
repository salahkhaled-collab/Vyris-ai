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
import { notifyAssigned } from "@/lib/notify";
import { removeTaskEvents, syncTasksToCalendar } from "@/lib/task-calendar";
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

  if (body.assigneeId !== undefined) {
    const canManage = await prisma.task.findFirst({
      where: { id: params.id, ...taskManageWhere(scope) },
      select: { id: true },
    });
    if (!canManage) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  if (typeof body.assigneeId === "string" && !(await isValidAssignee(scope, body.assigneeId))) {
    return NextResponse.json({ error: "invalid_assignee" }, { status: 400 });
  }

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
    await notifyAssigned(scope.userId, scope.workspaceId, updated, updated.assigneeId, task.assigneeId);
  }
  if (body.title !== undefined || body.status !== undefined || body.dueDate !== undefined || body.assigneeId !== undefined) {
    await syncTasksToCalendar([updated.id]);
  }

  return NextResponse.json(updated);
}

export const maxDuration = 30;

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const scope = await getScope(session.user.id);
  const task = await prisma.task.findFirst({
    where: { id: params.id, ...taskManageWhere(scope) },
    select: { id: true, title: true, projectId: true },
  });
  if (!task) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const calendarRows = await prisma.task.findMany({
    where: { OR: [{ id: task.id }, { parentId: task.id }], calendarSig: { not: null } },
    select: { id: true, calendarEventId: true, calendarUserId: true, calendarSig: true },
  });
  const subtaskIds = (await prisma.task.findMany({ where: { parentId: task.id }, select: { id: true } })).map((t) => t.id);
  await prisma.$transaction([
    prisma.comment.deleteMany({ where: { targetKind: "TASK", targetId: { in: [task.id, ...subtaskIds] } } }),
    prisma.spaceItem.deleteMany({ where: { kind: "TASK", refId: { in: [task.id, ...subtaskIds] } } }),
    prisma.spaceLink.deleteMany({ where: linksTouching([task.id, ...subtaskIds].map((id) => cardKey("TASK", id))) }),
    prisma.task.delete({ where: { id: params.id } }),
  ]);
  await logActivity(scope, { verb: "deleted", targetKind: "TASK", targetId: task.id, projectId: task.projectId, summary: task.title });
  await removeTaskEvents(calendarRows);
  return NextResponse.json({ deleted: true });
}
