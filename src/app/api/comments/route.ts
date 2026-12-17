import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { workspaceMembersWhere } from "@/lib/workspace";
import { logActivity } from "@/lib/activity";
import { targetProject } from "@/lib/comment-target";
import { notify } from "@/lib/notify";
import { eventHref } from "@/lib/activity-format";
import {
  commentSelect,
  filterMentions,
  isCommentTarget,
  parseCommentCreate,
} from "@/lib/comments";

const COMMENT_LIST_CAP = 200;

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const targetKind = req.nextUrl.searchParams.get("targetKind");
  const targetId = req.nextUrl.searchParams.get("targetId");
  if (!isCommentTarget(targetKind) || !targetId) {
    return NextResponse.json({ error: "invalid_target", message: "Comment on a task, a project or a doc." }, { status: 400 });
  }
  const scope = await getScope(session.user.id);
  if (!(await targetProject(scope, targetKind, targetId))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  const comments = await prisma.comment.findMany({
    where: { workspaceId: scope.workspaceId, targetKind, targetId },
    orderBy: { createdAt: "asc" },
    take: COMMENT_LIST_CAP,
    select: commentSelect,
  });
  return NextResponse.json({ comments });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const input = parseCommentCreate(await req.json().catch(() => null));
  if ("error" in input) return NextResponse.json(input, { status: 400 });

  const scope = await getScope(session.user.id);
  const target = await targetProject(scope, input.targetKind, input.targetId);
  if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const { projectId } = target;

  const members = input.mentions.length
    ? await prisma.user.findMany({
        where: { id: { in: input.mentions }, ...workspaceMembersWhere(scope.workspaceId) },
        select: { id: true },
      })
    : [];

  const comment = await prisma.comment.create({
    data: {
      workspaceId: scope.workspaceId,
      projectId,
      targetKind: input.targetKind,
      targetId: input.targetId,
      authorId: scope.userId,
      body: input.body,
      mentions: filterMentions(input.mentions, members.map((m) => m.id)),
    },
    select: commentSelect,
  });

  await logActivity(scope, {
    verb: "commented",
    targetKind: "COMMENT",
    targetId: comment.id,
    projectId,
    summary: input.body.slice(0, 100),
  });
  const link = eventHref({ verb: "commented", targetKind: input.targetKind, targetId: input.targetId, projectId });
  const who = session.user.name || session.user.email || "Someone";
  await Promise.all(
    filterMentions(input.mentions, members.map((m) => m.id))
      .filter((id) => id !== scope.userId)
      .map((id) => notify(id, scope.workspaceId, "mention", `${who} mentioned you`, input.body, link, `mention:${comment.id}`))
  );
  return NextResponse.json({ comment });
}
