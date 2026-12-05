import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { docAccessWhere } from "@/lib/docs";
import { notFound, requireScope } from "@/lib/docs-server";

/** One version of a visible doc, with its content. */
export async function GET(_req: NextRequest, { params }: { params: { id: string; vid: string } }) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const version = await prisma.docVersion.findFirst({
    where: { id: params.vid, docId: params.id, doc: docAccessWhere(auth.scope) },
    select: { id: true, title: true, content: true, createdAt: true, author: { select: { id: true, name: true } } },
  });
  return version ? NextResponse.json({ version }) : notFound();
}
