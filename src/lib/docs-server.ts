import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import type { Scope } from "@/lib/ai/scope";
import { getScope } from "@/lib/task-access";
import { docAccessWhere, docSelect } from "@/lib/docs";

export async function requireScope(): Promise<{ scope: Scope } | { res: NextResponse }> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return { res: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) };
  return { scope: await getScope(session.user.id) };
}

export async function loadDoc(scope: Scope, id: string) {
  const doc = await prisma.doc.findFirst({ where: { id, ...docAccessWhere(scope) }, select: docSelect });
  if (!doc) return null;
  const { updatedById, ...rest } = doc;
  const updatedBy = updatedById
    ? await prisma.user.findUnique({ where: { id: updatedById }, select: { id: true, name: true } })
    : null;
  return { ...rest, updatedBy, canManage: doc.owner.id === scope.userId };
}

export const notFound = () => NextResponse.json({ error: "not_found" }, { status: 404 });
