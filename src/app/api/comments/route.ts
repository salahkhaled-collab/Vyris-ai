import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { getScope, taskAccessWhere } from "@/lib/task-access";
import { workspaceMembersWhere } from "@/lib/workspace";
import { logActivity } from "@/lib/activity";
import { docAccessWhere, docEventProject } from "@/lib/docs";
import {
  commentSelect,
  filterMentions,
  isCommentTarget,
  parseCommentCreate,
  type CommentTargetKind,
} from "@/lib/comments";

const COMMENT_LIST_CAP = 200;

/**
 * The target's project when the caller can see the target, else null (not found).
 * A private doc has no project for comments and activity: { projectId: null }.
 */
async function targetProject(scope: Scope, kind: CommentTargetKind, id: string): Promise<{ projectId: string | null } | null> {
  if (kind === "TASK") {
    const t = await prisma.task.findFirst({ where: { id, ...taskAccessWhere(scope) }, select: { projectId: true } });
    return t ? { projectId: t.projectId } : null;
  }
  if (kind === "DOC") {
    const d = await prisma.doc.findFirst({ where: { id, ...docAccessWhere(scope) }, select: { visibility: true, projectId: true } });
    return d ? { projectId: docEventProject(d) } : null;
  }
  const p = await prisma.project.findFirst({ where: { id, ...scopeFilter(scope) }, select: { id: true } });
  return p ? { projectId: p.id } : null;
}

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

  // Only people in this workspace can be mentioned.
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
  return NextResponse.json({ comment });
}
