import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { ProjectStatus } from "@prisma/client";
import { getScope } from "@/lib/task-access";
import { scopeFilter } from "@/lib/ai/scope";
import { logActivity } from "@/lib/activity";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const scope = await getScope(session.user.id);

  // Visible projects: ones you own, plus team projects if you're on a team.
  const projects = await prisma.project.findMany({
    where: {
      ...scopeFilter(scope),
    },
    include: {
      // Subtasks belong to their parent task (Tasks page), not the project list or its progress.
      tasks: { where: { parentId: null }, orderBy: { createdAt: "asc" } },
      owner: { select: { id: true, name: true, image: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return NextResponse.json({ projects });
}

interface CreateProjectBody {
  title: string;
  description?: string;
  shareWithTeam?: boolean;
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let body: CreateProjectBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  if (!body.title?.trim()) {
    return NextResponse.json({ error: "missing_title" }, { status: 400 });
  }

  const scope = await getScope(session.user.id);

  const project = await prisma.project.create({
    data: {
      title: body.title.trim(),
      description: body.description?.trim() || null,
      ownerId: session.user.id,
      workspaceId: scope.workspaceId,
      teamId: body.shareWithTeam ? scope.teamId : null,
      status: "ACTIVE" as ProjectStatus,
    },
    include: { tasks: true, owner: { select: { id: true, name: true, image: true } } },
  });

  await logActivity(scope, { verb: "created", targetKind: "PROJECT", targetId: project.id, projectId: project.id, summary: project.title });

  return NextResponse.json(project);
}
