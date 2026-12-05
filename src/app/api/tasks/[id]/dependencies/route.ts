import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope, taskAccessWhere, taskManageWhere } from "@/lib/task-access";
import { wouldCreateCycle } from "@/lib/task-deps";

// "Task :id waits on dependsOnId" (ADR 0003). Both tasks visible, same project,
// no cycles; changing what a task waits on needs manage rights on it.

const bad = (error: string, message: string, status = 400) => NextResponse.json({ error, message }, { status });

async function load(taskId: string, dependsOnId: unknown) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return { res: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) };
  if (typeof dependsOnId !== "string" || !dependsOnId || dependsOnId.length > 100) {
    return { res: bad("invalid_dependency", "Pick the task this one waits on.") };
  }
  const scope = await getScope(session.user.id);
  const task = await prisma.task.findFirst({
    where: { id: taskId, ...taskManageWhere(scope) },
    select: { id: true, projectId: true },
  });
  if (!task) return { res: bad("not_found", "Task not found, or you can't change it.", 404) };
  return { task, dependsOnId, scope };
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const b = await req.json().catch(() => null);
  const r = await load(params.id, b?.dependsOnId);
  if (r.res) return r.res;
  const { task, dependsOnId, scope } = r;
  if (dependsOnId === task.id) return bad("self_dependency", "A task can't wait on itself.");

  const other = await prisma.task.findFirst({
    where: { id: dependsOnId, ...taskAccessWhere(scope) },
    select: { projectId: true },
  });
  if (!other) return bad("not_found", "That task wasn't found.", 404);
  if (other.projectId !== task.projectId) return bad("other_project", "Dependencies must be in the same project.");

  // Edges are same-project only, so the project's edges are the whole graph to walk.
  const edges = await prisma.taskDependency.findMany({
    where: { task: { projectId: task.projectId } },
    select: { taskId: true, dependsOnId: true },
  });
  if (wouldCreateCycle(edges, task.id, dependsOnId)) {
    return bad("cycle", "That would make the tasks wait on each other.");
  }

  await prisma.taskDependency.upsert({
    where: { taskId_dependsOnId: { taskId: task.id, dependsOnId } },
    create: { taskId: task.id, dependsOnId },
    update: {},
  });
  return NextResponse.json({ taskId: task.id, dependsOnId });
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const r = await load(params.id, req.nextUrl.searchParams.get("dependsOnId"));
  if (r.res) return r.res;
  await prisma.taskDependency.deleteMany({ where: { taskId: r.task.id, dependsOnId: r.dependsOnId } });
  return NextResponse.json({ deleted: true });
}
