import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";

/** GET /api/bots/runs: my bots' recent runs in this workspace, newest first. */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const runs = await prisma.botRun.findMany({
    where: { userId: scope.userId, workspaceId: scope.workspaceId },
    orderBy: { createdAt: "desc" },
    take: 30,
    select: { id: true, status: true, reply: true, actions: true, handled: true, createdAt: true, bot: { select: { id: true, name: true } } },
  });
  return NextResponse.json({ runs });
}
