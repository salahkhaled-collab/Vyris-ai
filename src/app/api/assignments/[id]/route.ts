import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseAssignmentInput } from "@/lib/study";
import { assignmentSelect, ownWhere, ownsCourse, studyScope } from "@/lib/study-server";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const body = parseAssignmentInput(await req.json().catch(() => null), true);
  if ("error" in body) return NextResponse.json(body, { status: 400 });
  if (body.courseId && !(await ownsCourse(scope, body.courseId))) {
    return NextResponse.json({ error: "invalid_course", message: "Unknown course." }, { status: 400 });
  }
  const existing = await prisma.assignment.findFirst({
    where: { id: params.id, ...ownWhere(scope) },
    select: { doneAt: true },
  });
  if (!existing) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const { done, ...rest } = body;
  // Keep the original finish time when "done" is sent again.
  const doneAt = done === undefined ? undefined : done ? existing.doneAt ?? new Date() : null;
  // updateMany + ownership again, so a delete in between gives 404, not a 500.
  const { count } = await prisma.assignment.updateMany({
    where: { id: params.id, ...ownWhere(scope) },
    data: { ...rest, ...(doneAt !== undefined && { doneAt }) },
  });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const updated = await prisma.assignment.findUnique({ where: { id: params.id }, select: assignmentSelect });
  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const { count } = await prisma.assignment.deleteMany({ where: { id: params.id, ...ownWhere(scope) } });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
