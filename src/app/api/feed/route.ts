// GET /api/feed?projectId=&before=<ISO>&limit= : the activity feed (ADR 0003).
// Newest first. A project the caller can't see simply returns no events.
// (/api/activity is the visit counter, not this.)
import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { activityWhere } from "@/lib/activity";
import { feedLimit } from "@/lib/activity-format";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const params = req.nextUrl.searchParams;
  const projectId = params.get("projectId") || undefined;
  const limit = feedLimit(params.get("limit"));
  // Cursor "<ISO>~<id>" (createdAt, then id) so events in the same millisecond are never skipped; a bare ISO date still works.
  const [beforeRaw, beforeId] = (params.get("before") ?? "").split("~");
  const before = beforeRaw ? new Date(beforeRaw) : null;
  if (before && Number.isNaN(before.getTime())) {
    return NextResponse.json({ error: "invalid_before" }, { status: 400 });
  }

  const scope = await getScope(session.user.id);
  const events = await prisma.activityEvent.findMany({
    where: { AND: [activityWhere(scope, projectId), ...(before ? [beforeId ? { OR: [{ createdAt: { lt: before } }, { createdAt: before, id: { lt: beforeId } }] } : { createdAt: { lt: before } }] : [])] },
    select: {
      id: true,
      verb: true,
      targetKind: true,
      targetId: true,
      projectId: true,
      summary: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
      project: { select: { id: true, title: true } },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });

  const last = events[events.length - 1];
  const nextBefore = events.length === limit ? `${last.createdAt.toISOString()}~${last.id}` : null;
  return NextResponse.json({ events, nextBefore });
}
