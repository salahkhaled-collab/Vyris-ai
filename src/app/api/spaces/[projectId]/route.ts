import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { scopeFilter } from "@/lib/ai/scope";
import { getScope, taskAccessWhere } from "@/lib/task-access";
import { cardKey, cleanCoord, layoutSpace } from "@/lib/spaces/layout";
import { visibleLinks } from "@/lib/spaces/links";
import { cardVisible } from "@/lib/spaces/access";
import { docAccessWhere } from "@/lib/docs";

const MAX_TASKS = 300;
const MAX_FILES = 100;
const MAX_DOCS = 100;

/** A project's 3D space: its tasks, files and shared docs the caller can see, with card positions. */
export async function GET(_req: NextRequest, { params }: { params: { projectId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);

  const project = await prisma.project.findFirst({
    where: { id: params.projectId, ...scopeFilter(scope) },
    select: { id: true, title: true, status: true, teamId: true },
  });
  if (!project) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const [tasks, files, docs, saved] = await Promise.all([
    prisma.task.findMany({
      where: { projectId: project.id, ...taskAccessWhere(scope) },
      orderBy: { createdAt: "asc" },
      take: MAX_TASKS,
      select: {
        id: true,
        title: true,
        status: true,
        dueDate: true,
        blockedReason: true,
        assignee: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
      },
    }),
    prisma.document.findMany({
      where: { projectId: project.id, ...scopeFilter(scope) },
      orderBy: { createdAt: "asc" },
      take: MAX_FILES,
      select: { id: true, filename: true, mimeType: true, sizeBytes: true, createdAt: true },
    }),
    // Only PROJECT docs: a private doc never shows in a shared space, even to its owner.
    prisma.doc.findMany({
      where: { projectId: project.id, visibility: "PROJECT", ...docAccessWhere(scope) },
      orderBy: { createdAt: "asc" },
      take: MAX_DOCS,
      select: { id: true, title: true, kind: true, updatedAt: true },
    }),
    prisma.spaceItem.findMany({
      where: { projectId: project.id, workspaceId: scope.workspaceId },
      select: { kind: true, refId: true, x: true, y: true },
    }),
  ]);
  const links = await prisma.spaceLink.findMany({
    where: { projectId: project.id, workspaceId: scope.workspaceId },
    select: { id: true, fromKey: true, toKey: true },
    take: 1000,
  });
  const keys = new Set([
    ...tasks.map((t) => cardKey("TASK", t.id)),
    ...files.map((f) => cardKey("FILE", f.id)),
    ...docs.map((d) => cardKey("DOC", d.id)),
  ]);

  return NextResponse.json({
    project,
    tasks,
    files,
    docs,
    cards: layoutSpace(tasks, files, saved, docs),
    links: visibleLinks(links, keys),
  });
}

/** Save where one card sits. Body: { kind: "TASK" | "FILE" | "DOC", refId, x, y }. */
export async function PUT(req: NextRequest, { params }: { params: { projectId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const kind = body?.kind;
  const refId = body?.refId;
  const x = cleanCoord(body?.x);
  const y = cleanCoord(body?.y);
  if ((kind !== "TASK" && kind !== "FILE" && kind !== "DOC") || typeof refId !== "string" || refId.length > 64 || x === null || y === null) {
    return NextResponse.json({ error: "invalid_body", message: "Send kind, refId, x and y." }, { status: 400 });
  }

  const project = await prisma.project.findFirst({
    where: { id: params.projectId, ...scopeFilter(scope) },
    select: { id: true },
  });
  if (!project) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // The card must be a task, file or shared doc of this project that the caller can see.
  const visible = await cardVisible(scope, project.id, kind, refId);
  if (!visible) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await prisma.spaceItem.upsert({
    where: { projectId_kind_refId: { projectId: project.id, kind, refId } },
    create: { workspaceId: scope.workspaceId, projectId: project.id, kind, refId, x, y, updatedById: scope.userId },
    update: { x, y, updatedById: scope.userId },
  });
  return NextResponse.json({ ok: true, x, y });
}
