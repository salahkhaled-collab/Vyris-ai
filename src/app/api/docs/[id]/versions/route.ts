import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { docAccessWhere } from "@/lib/docs";
import { notFound, requireScope } from "@/lib/docs-server";

const VERSION_LIST_CAP = 100;

/** A visible doc's saved versions, newest first. */
export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const doc = await prisma.doc.findFirst({ where: { id: params.id, ...docAccessWhere(auth.scope) }, select: { id: true } });
  if (!doc) return notFound();
  const versions = await prisma.docVersion.findMany({
    where: { docId: doc.id },
    orderBy: { createdAt: "desc" },
    take: VERSION_LIST_CAP,
    select: { id: true, title: true, createdAt: true, author: { select: { id: true, name: true } } },
  });
  return NextResponse.json({ versions });
}
