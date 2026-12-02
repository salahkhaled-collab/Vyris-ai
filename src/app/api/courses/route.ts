import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCourseInput } from "@/lib/study";
import { ownWhere, studyScope } from "@/lib/study-server";

const MAX_COURSES = 100;

export async function GET() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const courses = await prisma.course.findMany({
    where: ownWhere(scope),
    orderBy: { name: "asc" },
    take: MAX_COURSES,
    select: { id: true, name: true, code: true, _count: { select: { assignments: { where: { doneAt: null } } } } },
  });
  return NextResponse.json({
    courses: courses.map(({ _count, ...c }) => ({ ...c, openAssignments: _count.assignments })),
  });
}

export async function POST(req: NextRequest) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const body = parseCourseInput(await req.json().catch(() => null), false);
  if ("error" in body) return NextResponse.json(body, { status: 400 });
  if ((await prisma.course.count({ where: ownWhere(scope) })) >= MAX_COURSES) {
    return NextResponse.json({ error: "too_many", message: `You can have up to ${MAX_COURSES} courses.` }, { status: 400 });
  }
  const course = await prisma.course.create({
    data: { ...ownWhere(scope), name: body.name!, code: body.code ?? null },
    select: { id: true, name: true, code: true },
  });
  return NextResponse.json({ ...course, openAssignments: 0 }, { status: 201 });
}
