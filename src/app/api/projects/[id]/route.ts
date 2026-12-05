import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { logActivity } from "@/lib/activity";
import { ProjectStatus } from "@prisma/client";

const VALID_STATUSES: ProjectStatus[] = ["ACTIVE", "PAUSED", "DONE"];
const STATUS_WORD: Record<ProjectStatus, string> = { ACTIVE: "Active", PAUSED: "Paused", DONE: "Done" };

interface PatchBody {
  title?: string;
  description?: string;
  status?: ProjectStatus;
  /** true shares with the owner's own team; false makes it private again. */
  shareWithTeam?: boolean;
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const project = await prisma.project.findUnique({ where: { id: params.id } });
  // A project in another workspace is treated as not found here.
  if (!project || project.workspaceId !== (await getScope(session.user.id)).workspaceId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (project.ownerId !== session.user.id) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  let body: PatchBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  if (body.title !== undefined && (typeof body.title !== "string" || !body.title.trim())) {
    return NextResponse.json({ error: "invalid_title", message: "Project name can't be empty." }, { status: 400 });
  }

  if (body.status && !VALID_STATUSES.includes(body.status)) {
    return NextResponse.json({ error: "invalid_status" }, { status: 400 });
  }

  // Sharing: only the owner gets here (checked above). The team always comes from
  // the owner's active workspace, never from the request body.
  let teamId: string | null | undefined;
  if (typeof body.shareWithTeam === "boolean") {
    if (body.shareWithTeam) {
      const owner = await getScope(session.user.id);
      if (!owner.teamId) {
        return NextResponse.json(
          { error: "no_team", message: "Enable a Team workspace before sharing." },
          { status: 400 }
        );
      }
      teamId = owner.teamId;
    } else {
      teamId = null;
    }
  }

  const updated = await prisma.project.update({
    where: { id: params.id },
    data: {
      ...(body.title !== undefined && { title: body.title.trim() }),
      ...(body.description !== undefined && { description: body.description.trim() || null }),
      ...(body.status !== undefined && { status: body.status }),
      ...(teamId !== undefined && { teamId }),
    },
    include: { tasks: true, owner: { select: { id: true, name: true, image: true } } },
  });

  // Activity: only real changes, after the write succeeded.
  const scope = await getScope(session.user.id);
  const log = (verb: "shared" | "status", summary: string) =>
    logActivity(scope, { verb, targetKind: "PROJECT", targetId: updated.id, projectId: updated.id, summary });
  if (updated.title !== project.title) await log("status", `project '${project.title}': renamed to '${updated.title}'`);
  if (updated.status !== project.status) await log("status", `project '${updated.title}' to ${STATUS_WORD[updated.status]}`);
  if (updated.teamId !== project.teamId) {
    if (updated.teamId) await log("shared", updated.title);
    else await log("status", `project '${updated.title}': made private`);
  }

  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const project = await prisma.project.findUnique({ where: { id: params.id } });
  // A project in another workspace is treated as not found here.
  if (!project || project.workspaceId !== (await getScope(session.user.id)).workspaceId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (project.ownerId !== session.user.id) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  await prisma.project.delete({ where: { id: params.id } });
  // projectId null: the delete cascades the project's events, and this one must survive (only the actor sees it).
  await logActivity(await getScope(session.user.id), {
    verb: "deleted",
    targetKind: "PROJECT",
    targetId: project.id,
    projectId: null,
    summary: project.title,
  });
  return NextResponse.json({ deleted: true });
}
