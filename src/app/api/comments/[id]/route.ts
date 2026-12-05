import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { commentSelect, parseCommentBody } from "@/lib/comments";

/** Only the author edits or deletes a comment, in the active workspace. */
async function ownComment(id: string) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return { res: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) };
  const scope = await getScope(session.user.id);
  const c = await prisma.comment.findFirst({
    where: { id, authorId: scope.userId, workspaceId: scope.workspaceId },
    select: { id: true },
  });
  if (!c) return { res: NextResponse.json({ error: "not_found" }, { status: 404 }) };
  return { id: c.id };
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const own = await ownComment(params.id);
  if (own.res) return own.res;
  const b = await req.json().catch(() => null);
  const body = parseCommentBody(b?.body);
  if (typeof body !== "string") return NextResponse.json(body, { status: 400 });
  const comment = await prisma.comment.update({
    where: { id: own.id },
    data: { body, editedAt: new Date() },
    select: commentSelect,
  });
  return NextResponse.json({ comment });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const own = await ownComment(params.id);
  if (own.res) return own.res;
  await prisma.comment.delete({ where: { id: own.id } });
  return NextResponse.json({ deleted: true });
}
