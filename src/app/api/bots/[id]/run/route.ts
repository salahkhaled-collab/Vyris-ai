import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { consume, HOUR } from "@/lib/rate-limit";
import { runBotOnce } from "@/lib/bots-runner";

export const maxDuration = 60;

const DEFAULT_TASK = "Do your job now for today and report briefly. Propose any changes for approval.";

/** POST /api/bots/[id]/run: run my bot now (its scheduled task, or its job for today). Owner only. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const bot = await prisma.bot.findFirst({
    where: { id: params.id, workspaceId: scope.workspaceId, ownerId: scope.userId },
    select: { id: true, name: true, ownerId: true, workspaceId: true, scheduleTask: true, lastRunAt: true },
  });
  if (!bot) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!(await consume(`bot-run:${scope.userId}`, 10, HOUR))) {
    return NextResponse.json({ error: "rate_limited", message: "That's a lot of runs. Try again in a while." }, { status: 429 });
  }
  const run = await runBotOnce(bot, bot.scheduleTask || DEFAULT_TASK);
  return NextResponse.json({ run });
}
