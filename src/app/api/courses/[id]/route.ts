import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseCourseInput } from "@/lib/study";
import { ownWhere, studyScope } from "@/lib/study-server";

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const body = parseCourseInput(await req.json().catch(() => null), true);
  if ("error" in body) return NextResponse.json(body, { status: 400 });
  const { count } = await prisma.course.updateMany({ where: { id: params.id, ...ownWhere(scope) }, data: body });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const course = await prisma.course.findUnique({ where: { id: params.id }, select: { id: true, name: true, code: true } });
  return NextResponse.json(course);
}

/** Deletes the course; its assignments stay, without a course. */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const { count } = await prisma.course.deleteMany({ where: { id: params.id, ...ownWhere(scope) } });
  if (!count) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ deleted: true });
}
