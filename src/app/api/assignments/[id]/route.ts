import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseAssignmentInput } from "@/lib/study";
import { assignmentSelect, ownWhere, ownsCourse, studyScope } from "@/lib/study-server";
import { removeStudyEvent, syncStudyCalendar } from "@/lib/study-calendar";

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
  const doneAt = done === undefined ? undefined : done ? existing.doneAt ?? new Date() : null;
  const { count } = await prisma.assignment.updateMany({
    where: { id: params.id, ...ownWhere(scope) },
    data: { ...rest, ...(doneAt !== undefined && { doneAt }) },
  });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await syncStudyCalendar(scope, { ids: [params.id] }).catch(() => null);
  const updated = await prisma.assignment.findUnique({ where: { id: params.id }, select: assignmentSelect });
  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const existing = await prisma.assignment.findFirst({ where: { id: params.id, ...ownWhere(scope) }, select: { calendarSig: true, calendarEventId: true } });
  const { count } = await prisma.assignment.deleteMany({ where: { id: params.id, ...ownWhere(scope) } });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (existing?.calendarSig) await removeStudyEvent(scope.userId, params.id, existing.calendarEventId).catch(() => null);
  return NextResponse.json({ deleted: true });
}
