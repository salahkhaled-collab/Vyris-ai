import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { linkEnds, parseCardKey } from "@/lib/spaces/links";
import { cardVisible, visibleProject } from "@/lib/spaces/access";

const MAX_LINKS = 1000;

/** Connect two cards. Body: { a, b } (card keys). Both must be visible to the caller. */
export async function POST(req: NextRequest, { params }: { params: { projectId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const body = (await req.json().catch(() => null)) as { a?: unknown; b?: unknown } | null;
  const ends = linkEnds(body?.a, body?.b);
  if (!ends) return NextResponse.json({ error: "invalid_body", message: "Pick two different items to connect." }, { status: 400 });

  const project = await visibleProject(scope, params.projectId);
  if (!project) return NextResponse.json({ error: "not_found" }, { status: 404 });
  for (const key of ends) {
    const c = parseCardKey(key)!;
    if (!(await cardVisible(scope, project.id, c.kind, c.refId))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if ((await prisma.spaceLink.count({ where: { projectId: project.id } })) >= MAX_LINKS) {
    return NextResponse.json({ error: "too_many", message: "This space has too many connections." }, { status: 400 });
  }

  const where = { projectId_fromKey_toKey: { projectId: project.id, fromKey: ends[0], toKey: ends[1] } };
  const select = { id: true, fromKey: true, toKey: true };
  const link = await prisma.spaceLink
    .upsert({
      where,
      create: { workspaceId: scope.workspaceId, projectId: project.id, fromKey: ends[0], toKey: ends[1], createdById: scope.userId },
      update: {},
      select,
    })
    // Two clicks at once: the other request created it first; return that one.
    .catch(async (e: { code?: string }) => {
      if (e?.code === "P2002") return prisma.spaceLink.findUniqueOrThrow({ where, select });
      throw e;
    });
  return NextResponse.json({ link });
}

/** Remove a connection: ?id=. The caller must be able to see both ends (as when it is shown). */
export async function DELETE(req: NextRequest, { params }: { params: { projectId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const id = req.nextUrl.searchParams.get("id") ?? "";

  const project = await visibleProject(scope, params.projectId);
  if (!project) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const link = await prisma.spaceLink.findFirst({ where: { id, projectId: project.id, workspaceId: scope.workspaceId } });
  if (!link) return NextResponse.json({ error: "not_found" }, { status: 404 });
  for (const key of [link.fromKey, link.toKey]) {
    const c = parseCardKey(key);
    if (!c || !(await cardVisible(scope, project.id, c.kind, c.refId))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  await prisma.spaceLink.delete({ where: { id: link.id } });
  return NextResponse.json({ ok: true });
}
