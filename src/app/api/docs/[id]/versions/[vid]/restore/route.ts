import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logActivity } from "@/lib/activity";
import { docAccessWhere, docEventProject, contentText } from "@/lib/docs";
import { loadDoc, notFound, requireScope } from "@/lib/docs-server";

/** Put a version's title and content back on the doc; the restore is itself a new version. */
export async function POST(_req: NextRequest, { params }: { params: { id: string; vid: string } }) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const version = await prisma.docVersion.findFirst({
    where: { id: params.vid, docId: params.id, doc: docAccessWhere(scope) },
    select: { title: true, content: true, doc: { select: { id: true, visibility: true, projectId: true } } },
  });
  if (!version) return notFound();
  const content = version.content as Prisma.InputJsonValue;
  await prisma.$transaction([
    prisma.doc.update({
      where: { id: version.doc.id },
      // ydoc: null makes the realtime server rebuild the live doc from the restored content.
      data: { title: version.title, content, text: contentText(version.content), updatedById: scope.userId, ydoc: null },
    }),
    prisma.docVersion.create({ data: { docId: version.doc.id, title: version.title, content, authorId: scope.userId } }),
  ]);
  await logActivity(scope, {
    verb: "edited",
    targetKind: "DOC",
    targetId: version.doc.id,
    projectId: docEventProject(version.doc),
    summary: version.title,
  });
  return NextResponse.json({ doc: await loadDoc(scope, version.doc.id) });
}
