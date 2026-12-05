import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cardKey } from "@/lib/spaces/layout";
import { linksTouching } from "@/lib/spaces/links";
import { scopeFilter } from "@/lib/ai/scope";
import { logActivity } from "@/lib/activity";
import {
  CONFLICT_MESSAGE,
  DOC_VISIBILITIES,
  checkDocContent,
  cleanDocTitle,
  docAccessWhere,
  docEventProject,
  docText,
  contentText,
  contentMatchesKind,
  isEditConflict,
  parseBaseUpdatedAt,
  versionDue,
  VERSION_EVERY_MS,
} from "@/lib/docs";
import { loadDoc, notFound, requireScope } from "@/lib/docs-server";
import { realtimeConfig } from "@/lib/realtime-config";

type Params = { params: { id: string } };

export async function GET(_req: NextRequest, { params }: Params) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const doc = await loadDoc(auth.scope, params.id);
  return doc ? NextResponse.json({ doc }) : notFound();
}

/**
 * Save edits ({ title?, content?, baseUpdatedAt }) and/or, owner only, sharing
 * ({ visibility?, projectId? }). Edits are rejected with 409 when the doc changed
 * since the editor loaded baseUpdatedAt.
 */
export async function PATCH(req: NextRequest, { params }: Params) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const b = ((await req.json().catch(() => null)) ?? {}) as Record<string, unknown>;

  const doc = await prisma.doc.findFirst({
    where: { id: params.id, ...docAccessWhere(scope) },
    select: { id: true, ownerId: true, title: true, kind: true, visibility: true, projectId: true, updatedAt: true, ydoc: true },
  });
  if (!doc) return notFound();

  const data: Prisma.DocUncheckedUpdateManyInput = {};
  const editing = b.title !== undefined || b.content !== undefined;
  const sharing = b.visibility !== undefined || b.projectId !== undefined;
  if (!editing && !sharing) return NextResponse.json({ error: "invalid_body", message: "Nothing to change." }, { status: 400 });

  let next = { visibility: doc.visibility as string, projectId: doc.projectId };
  if (sharing) {
    if (doc.ownerId !== scope.userId) {
      return NextResponse.json({ error: "forbidden", message: "Only the owner can change who sees this doc." }, { status: 403 });
    }
    const visibility = b.visibility ?? doc.visibility;
    // A private doc belongs to no project (so deleting a project never deletes private docs).
    const projectId = visibility === "PRIVATE" ? null : b.projectId === undefined ? doc.projectId : b.projectId;
    if (!DOC_VISIBILITIES.includes(visibility as never) || (projectId !== null && (typeof projectId !== "string" || projectId.length > 64))) {
      return NextResponse.json({ error: "invalid_body", message: "Unknown visibility or project." }, { status: 400 });
    }
    if (visibility === "PROJECT" && !projectId) {
      return NextResponse.json({ error: "project_required", message: "Pick a project to share this doc with." }, { status: 400 });
    }
    // Check access every time a doc is shared, even into the project it was in before.
    if (projectId && !(await prisma.project.findFirst({ where: { id: projectId, ...scopeFilter(scope) }, select: { id: true } }))) {
      return notFound();
    }
    next = { visibility: visibility as string, projectId: projectId as string | null };
    data.visibility = next.visibility as (typeof DOC_VISIBILITIES)[number];
    data.projectId = next.projectId;
  }

  let base: Date | null = null;
  if (editing) {
    base = parseBaseUpdatedAt(b.baseUpdatedAt);
    if (!base) return NextResponse.json({ error: "missing_base", message: "Send baseUpdatedAt with edits." }, { status: 400 });
    if (b.content !== undefined) {
      // Once a doc has live state and live editing is switched on, content changes only go through the
      // realtime server; a REST save here could be overwritten by its in-memory copy.
      if (doc.ydoc && realtimeConfig({ REALTIME_SECRET: process.env.REALTIME_SECRET, NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL })) {
        return NextResponse.json(
          { error: "live_session", message: "This document uses live editing. Reload the page to edit it live." },
          { status: 409 }
        );
      }
      const check = checkDocContent(b.content);
      if (!check.ok) return NextResponse.json({ error: check.error, message: check.message }, { status: check.status });
      if (!contentMatchesKind(doc.kind, b.content)) {
        return NextResponse.json({ error: "invalid_content", message: "This content doesn't match the kind of document." }, { status: 400 });
      }
      data.content = b.content as Prisma.InputJsonValue;
      data.text = contentText(b.content);
      // A non-live save replaces the live state: the realtime server rebuilds it from content.
      data.ydoc = null;
    }
    if (b.title !== undefined) data.title = cleanDocTitle(b.title);
    data.updatedById = scope.userId;
  }

  const conflict = async () => {
    const cur = await loadDoc(scope, doc.id);
    return NextResponse.json(
      { error: "conflict", message: CONFLICT_MESSAGE, updatedAt: cur?.updatedAt ?? null, updatedBy: cur?.updatedBy ?? null },
      { status: 409 }
    );
  };
  if (base && isEditConflict(doc.updatedAt, base)) return conflict();

  // Conditional on updatedAt so two saves racing past the check above can't both win.
  const { count } = await prisma.doc.updateMany({ where: { id: doc.id, ...(base ? { updatedAt: base } : {}) }, data });
  if (!count) return conflict();

  const title = (data.title as string | undefined) ?? doc.title;
  const eventProject = docEventProject(next);
  if (sharing && (next.visibility !== doc.visibility || next.projectId !== doc.projectId)) {
    await prisma.comment.updateMany({ where: { targetKind: "DOC", targetId: doc.id }, data: { projectId: eventProject } });
    if (next.visibility === "PROJECT") {
      await logActivity(scope, { verb: "shared", targetKind: "DOC", targetId: doc.id, projectId: eventProject, summary: title });
    }
  }

  if (editing) {
    const last = await prisma.docVersion.findFirst({
      where: { docId: doc.id, authorId: scope.userId, createdAt: { gte: new Date(Date.now() - VERSION_EVERY_MS) } },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    if (versionDue(last?.createdAt ?? null)) {
      const saved = await prisma.doc.findUnique({ where: { id: doc.id }, select: { title: true, content: true } });
      if (saved) {
        await prisma.docVersion.create({
          data: { docId: doc.id, title: saved.title, content: saved.content as Prisma.InputJsonValue, authorId: scope.userId },
        });
        await logActivity(scope, { verb: "edited", targetKind: "DOC", targetId: doc.id, projectId: eventProject, summary: saved.title });
      }
    }
  }

  return NextResponse.json({ doc: await loadDoc(scope, doc.id) });
}

/** Owner only. Removes the doc, its versions (cascade), comments and 3D card position. */
export async function DELETE(_req: NextRequest, { params }: Params) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const doc = await prisma.doc.findFirst({
    where: { id: params.id, ...docAccessWhere(scope) },
    select: { id: true, ownerId: true, title: true },
  });
  if (!doc) return notFound();
  if (doc.ownerId !== scope.userId) {
    return NextResponse.json({ error: "forbidden", message: "Only the owner can delete this doc." }, { status: 403 });
  }
  await prisma.$transaction([
    prisma.comment.deleteMany({ where: { targetKind: "DOC", targetId: doc.id } }),
    prisma.spaceItem.deleteMany({ where: { kind: "DOC", refId: doc.id } }),
    prisma.spaceLink.deleteMany({ where: linksTouching([cardKey("DOC", doc.id)]) }),
    prisma.doc.delete({ where: { id: doc.id } }),
  ]);
  await logActivity(scope, { verb: "deleted", targetKind: "DOC", targetId: doc.id, projectId: null, summary: doc.title });
  return NextResponse.json({ deleted: true });
}
