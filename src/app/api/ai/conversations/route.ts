import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { ownedFilter } from "@/lib/ai/scope";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);

  const conversations = await prisma.aiConversation.findMany({
    where: { ...ownedFilter(scope) },
    orderBy: { updatedAt: "desc" },
    take: 50,
    select: { id: true, title: true, updatedAt: true },
  });
  return NextResponse.json({ conversations });
}