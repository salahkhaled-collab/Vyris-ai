import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope, taskAccessWhere } from "@/lib/task-access";
import { activityWhere } from "@/lib/activity";
import { visibleProject } from "@/lib/spaces/access";
import { contributionSince, summarizeContributions } from "@/lib/contributions";

const MAX_EVENTS = 5000;

/**
 * GET /api/projects/[id]/contributions?range=7|30|all: who did what in a project
 * (counts of real actions, plus open tasks per person). Names only, never emails.
 */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const project = await visibleProject(scope, params.id);
  if (!project) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { range, since } = contributionSince(req.nextUrl.searchParams.get("range"));
  const [events, tasks] = await Promise.all([
    prisma.activityEvent.findMany({
      where: { AND: [activityWhere(scope, project.id), ...(since ? [{ createdAt: { gte: since } }] : [])] },
      orderBy: { createdAt: "desc" },
      take: MAX_EVENTS,
      select: { verb: true, targetKind: true, actor: { select: { id: true, name: true } } },
    }),
    prisma.task.findMany({
      where: { projectId: project.id, status: { not: "DONE" }, ...taskAccessWhere(scope) },
      take: 1000,
      select: {
        status: true,
        dueDate: true,
        assignee: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
      },
    }),
  ]);

  const rows = summarizeContributions(
    events.map((e) => ({ actorId: e.actor?.id ?? null, actorName: e.actor?.name ?? null, verb: e.verb, targetKind: e.targetKind })),
    // Responsibility: the assignee, or the owner when nobody is assigned.
    tasks.map((t) => {
      const p = t.assignee ?? t.owner;
      return { personId: p.id, personName: p.name, status: t.status, dueDate: t.dueDate };
    })
  );
  return NextResponse.json({ range, rows, truncated: events.length === MAX_EVENTS });
}
