import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { scopeFilter } from "@/lib/ai/scope";
import { getScope, isValidAssignee, taskAccessWhere } from "@/lib/task-access";
import { logActivity } from "@/lib/activity";
import { parseTaskCreate } from "@/lib/task-input";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // Allow adding tasks if you own the project OR it's shared with your team.
  const scope = await getScope(session.user.id);
  const project = await prisma.project.findFirst({
    where: { id: params.id, ...scopeFilter(scope) },
    select: { id: true },
  });
  if (!project) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const body = parseTaskCreate(await req.json().catch(() => null));
  if ("error" in body) {
    return NextResponse.json(body, { status: 400 });
  }

  // Omitted/null assignee means "the owner", which is what every solo user gets.
  if (body.assigneeId && !(await isValidAssignee(scope, body.assigneeId))) {
    return NextResponse.json({ error: "invalid_assignee" }, { status: 400 });
  }

  // Subtasks are one level deep: the parent must be a visible top-level task of this project.
  if (body.parentId) {
    const parent = await prisma.task.findFirst({
      where: { id: body.parentId, projectId: params.id, parentId: null, ...taskAccessWhere(scope) },
      select: { id: true },
    });
    if (!parent) {
      return NextResponse.json(
        { error: "invalid_parent", message: "A subtask needs a top-level task of the same project." },
        { status: 400 }
      );
    }
  }

  const task = await prisma.task.create({
    data: {
      title: body.title,
      dueDate: body.dueDate,
      projectId: params.id,
      ownerId: session.user.id,
      assigneeId: body.assigneeId,
      priority: body.priority,
      parentId: body.parentId,
    },
  });

  await logActivity(scope, { verb: "created", targetKind: "TASK", targetId: task.id, projectId: params.id, summary: task.title });
  return NextResponse.json(task);
}
