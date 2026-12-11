import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseAssignmentInput } from "@/lib/study";
import { assignmentSelect, ownWhere, ownsCourse, studyScope } from "@/lib/study-server";
import { syncStudyCalendar } from "@/lib/study-calendar";

const MAX_LIST = 500;
const MAX_ASSIGNMENTS = 2000;

export async function GET() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const since = new Date(Date.now() - 30 * 86_400_000);
  const assignments = await prisma.assignment.findMany({
    where: { ...ownWhere(scope), OR: [{ doneAt: null }, { doneAt: { gte: since } }] },
    orderBy: { dueAt: "asc" },
    take: MAX_LIST,
    select: assignmentSelect,
  });
  return NextResponse.json({ assignments });
}

export async function POST(req: NextRequest) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const body = parseAssignmentInput(await req.json().catch(() => null), false);
  if ("error" in body) return NextResponse.json(body, { status: 400 });
  if (body.courseId && !(await ownsCourse(scope, body.courseId))) {
    return NextResponse.json({ error: "invalid_course", message: "Unknown course." }, { status: 400 });
  }
  if ((await prisma.assignment.count({ where: ownWhere(scope) })) >= MAX_ASSIGNMENTS) {
    return NextResponse.json({ error: "too_many", message: "Too many assignments. Delete some old ones first." }, { status: 400 });
  }
  const assignment = await prisma.assignment.create({
    data: {
      ...ownWhere(scope),
      title: body.title!,
      dueAt: body.dueAt!,
      courseId: body.courseId ?? null,
      notes: body.notes ?? null,
      doneAt: body.done ? new Date() : null,
    },
    select: assignmentSelect,
  });
  await syncStudyCalendar(scope, { ids: [assignment.id] }).catch(() => null);
  return NextResponse.json(assignment, { status: 201 });
}
