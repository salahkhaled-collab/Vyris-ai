import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import type { Prisma, TaskStatus } from "@prisma/client";
import { getScope, taskAccessWhere } from "@/lib/task-access";

const TASK_LIST_CAP = 500;
const STATUSES: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
const person = { select: { id: true, name: true } };
const brief = { select: { id: true, title: true, status: true } };

/**
 * Tasks visible to the caller across every project of the active workspace.
 * ?mine=1 (assigned to me, or mine with no assignee), ?projectId=, ?status=.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const scope = await getScope(session.user.id);
  const q = req.nextUrl.searchParams;

  // taskAccessWhere sets its own OR, so extra conditions go in AND.
  const and: Prisma.TaskWhereInput[] = [];
  if (q.get("mine") === "1") {
    and.push({ OR: [{ assigneeId: scope.userId }, { ownerId: scope.userId, assigneeId: null }] });
  }
  const projectId = q.get("projectId");
  if (projectId) and.push({ projectId });
  const status = q.get("status");
  if (status) {
    if (!STATUSES.includes(status as TaskStatus)) {
      return NextResponse.json({ error: "invalid_status", message: "Unknown task status." }, { status: 400 });
    }
    and.push({ status: status as TaskStatus });
  }

  const visible = taskAccessWhere(scope);
  const rows = await prisma.task.findMany({
    where: { ...visible, AND: and },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { priority: "desc" }, { createdAt: "asc" }],
    take: TASK_LIST_CAP,
    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      dueDate: true,
      blockedReason: true,
      parentId: true,
      ownerId: true,
      assigneeId: true,
      createdAt: true,
      project: { select: { id: true, title: true } },
      owner: person,
      assignee: person,
      // Related tasks are filtered by the same rule, so an assignee-only caller can't read the rest of a private project.
      subtasks: { ...brief, where: visible, orderBy: { createdAt: "asc" } },
      dependsOn: { where: { dependsOn: visible }, select: { dependsOn: brief } },
      blockingOf: { where: { task: visible }, select: { task: brief } },
    },
  });

  // A parent title is shown only if the caller can see the parent (assignee-only access must not reveal it).
  const parentIds = Array.from(new Set(rows.map((r) => r.parentId).filter((id): id is string => !!id)));
  const parents = parentIds.length
    ? await prisma.task.findMany({ where: { id: { in: parentIds }, ...visible }, select: { id: true, title: true } })
    : [];
  const parentById = new Map(parents.map((p) => [p.id, p]));

  const tasks = rows.map(({ dependsOn, blockingOf, subtasks, ...t }) => ({
    ...t,
    parent: t.parentId ? parentById.get(t.parentId) ?? null : null,
    subtasks,
    subtaskCounts: { total: subtasks.length, done: subtasks.filter((s) => s.status === "DONE").length },
    dependsOn: dependsOn.map((d) => d.dependsOn),
    blocking: blockingOf.map((d) => d.task),
  }));
  return NextResponse.json({ tasks, capped: rows.length === TASK_LIST_CAP });
}
