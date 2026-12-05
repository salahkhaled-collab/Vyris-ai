import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { scopeFilter } from "@/lib/ai/scope";
import { logActivity } from "@/lib/activity";
import {
  DOC_KINDS,
  DOC_VISIBILITIES,
  EMPTY_DOC,
  EMPTY_BOARD,
  cleanDocTitle,
  docAccessWhere,
  docEventProject,
  docPreview,
  docText,
} from "@/lib/docs";
import { loadDoc, notFound, requireScope } from "@/lib/docs-server";

const DOC_LIST_CAP = 200;

/** Docs the caller can see, newest first. ?projectId= narrows, ?q= searches title and text. */
export async function GET(req: NextRequest) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const projectId = req.nextUrl.searchParams.get("projectId") || undefined;
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 200);

  const rows = await prisma.doc.findMany({
    where: {
      AND: [
        docAccessWhere(scope),
        ...(projectId ? [{ projectId }] : []),
        ...(q
          ? [{ OR: [{ title: { contains: q, mode: "insensitive" as const } }, { text: { contains: q, mode: "insensitive" as const } }] }]
          : []),
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: DOC_LIST_CAP,
    // shortcut: loads full text to cut the preview; add a stored preview column if lists get slow.
    select: {
      id: true,
      title: true,
      kind: true,
      visibility: true,
      projectId: true,
      project: { select: { id: true, title: true } },
      owner: { select: { id: true, name: true } },
      updatedAt: true,
      text: true,
    },
  });
  const docs = rows.map(({ text, ...d }) => ({ ...d, preview: docPreview(text) }));
  return NextResponse.json({ docs });
}

/** Create a doc. Body: { title?, kind?, projectId?, visibility? }. */
export async function POST(req: NextRequest) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  const kind = b.kind ?? "DOC";
  const visibility = b.visibility ?? "PRIVATE";
  // Only shared docs belong to a project; a private doc has none.
  const projectId = b.visibility === "PROJECT" ? b.projectId ?? null : null;
  if (!DOC_KINDS.includes(kind as never) || !DOC_VISIBILITIES.includes(visibility as never)) {
    return NextResponse.json({ error: "invalid_body", message: "Unknown kind or visibility." }, { status: 400 });
  }
  if (projectId !== null && (typeof projectId !== "string" || projectId.length > 64)) {
    return NextResponse.json({ error: "invalid_body", message: "Unknown project." }, { status: 400 });
  }
  if (visibility === "PROJECT" && !projectId) {
    return NextResponse.json({ error: "project_required", message: "Pick a project to share this doc with." }, { status: 400 });
  }
  if (projectId && !(await prisma.project.findFirst({ where: { id: projectId, ...scopeFilter(scope) }, select: { id: true } }))) {
    return notFound();
  }

  const title = cleanDocTitle(b.title);
  const created = await prisma.doc.create({
    data: {
      workspaceId: scope.workspaceId,
      projectId,
      ownerId: scope.userId,
      kind: kind as (typeof DOC_KINDS)[number],
      visibility: visibility as (typeof DOC_VISIBILITIES)[number],
      title,
      content: kind === "BOARD" ? EMPTY_BOARD : EMPTY_DOC,
      text: "",
      updatedById: scope.userId,
    },
    select: { id: true, visibility: true, projectId: true },
  });
  await logActivity(scope, {
    verb: "created",
    targetKind: "DOC",
    targetId: created.id,
    projectId: docEventProject(created),
    summary: title,
  });
  return NextResponse.json({ doc: await loadDoc(scope, created.id) }, { status: 201 });
}
