// src/lib/study-server.ts
//
// Server side of Student Mode: who can see a course or assignment. Both are
// private to their owner and live in one workspace, so every query is limited
// to { userId, workspaceId } from the server-side scope, never the request.

import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import type { Scope } from "@/lib/ai/scope";

export function ownWhere(scope: Scope) {
  return { userId: scope.userId, workspaceId: scope.workspaceId };
}

/** The caller's scope, or a 401 response. */
export async function studyScope(): Promise<Scope | NextResponse> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  return getScope(session.user.id);
}

/** A course id from the request is only accepted if it belongs to the caller, in this workspace. */
export async function ownsCourse(scope: Scope, courseId: string): Promise<boolean> {
  const c = await prisma.course.findFirst({ where: { id: courseId, ...ownWhere(scope) }, select: { id: true } });
  return Boolean(c);
}

export const assignmentSelect = {
  id: true,
  title: true,
  dueAt: true,
  notes: true,
  doneAt: true,
  courseId: true,
  course: { select: { id: true, name: true, code: true } },
} as const;
