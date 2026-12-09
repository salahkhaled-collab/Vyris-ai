import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";

/**
 * PATCH /api/bots/runs/[runId] { actionId, state: "done" | "dismissed" }: remember
 * that a saved proposal was handled, so it isn't offered again. Running it goes
 * through POST /api/ai/actions like any other approval.
 */
export async function PATCH(req: NextRequest, { params }: { params: { runId: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const body = (await req.json().catch(() => null)) as { actionId?: unknown; state?: unknown } | null;
  const actionId = typeof body?.actionId === "string" ? body.actionId.slice(0, 200) : "";
  const state = body?.state === "done" || body?.state === "dismissed" ? body.state : null;
  if (!actionId || !state) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const run = await prisma.botRun.findFirst({
    where: { id: params.runId, userId: scope.userId, workspaceId: scope.workspaceId },
    select: { id: true, actions: true, handled: true },
  });
  if (!run) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const ids = Array.isArray(run.actions) ? (run.actions as { id?: string }[]).map((a) => a.id) : [];
  if (!ids.includes(actionId)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const handled = { ...((run.handled ?? {}) as Record<string, string>), [actionId]: state };
  await prisma.botRun.update({ where: { id: run.id }, data: { handled: handled as Prisma.InputJsonValue } });
  return NextResponse.json({ ok: true });
}
