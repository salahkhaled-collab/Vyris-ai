import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { myCalendarTasksWhere, syncTaskCalendar } from "@/lib/task-calendar";

export const maxDuration = 30;

const MAX_RANGE_MS = 62 * 86_400_000;

function parseDate(v: string | null): Date | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const from = parseDate(req.nextUrl.searchParams.get("from"));
  const to = parseDate(req.nextUrl.searchParams.get("to"));
  if (!from || !to || to <= from || to.getTime() - from.getTime() > MAX_RANGE_MS) {
    return NextResponse.json({ error: "invalid_range" }, { status: 400 });
  }

  const scope = await getScope(session.user.id);
  const [user, tasks, failing] = await Promise.all([
    prisma.user.findUnique({ where: { id: scope.userId }, select: { taskCalendar: true } }),
    prisma.task.findMany({
      where: { ...myCalendarTasksWhere(scope), dueDate: { gte: from, lt: to } },
      select: { id: true, title: true, dueDate: true, status: true },
      orderBy: { dueDate: "asc" },
      take: 300,
    }),
    prisma.task.findFirst({
      where: { OR: [{ calendarUserId: scope.userId }, myCalendarTasksWhere(scope)], calendarError: { not: null } },
      select: { calendarError: true },
    }),
  ]);

  return NextResponse.json({ enabled: user?.taskCalendar === true, syncError: user?.taskCalendar ? failing?.calendarError ?? null : null, tasks });
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
  if (typeof body?.enabled !== "boolean") return NextResponse.json({ error: "invalid_body" }, { status: 400 });

  await prisma.user.update({ where: { id: session.user.id }, data: { taskCalendar: body.enabled } });
  const result = await syncTaskCalendar(session.user.id).catch(() => null);
  return NextResponse.json({ enabled: body.enabled, connected: result?.connected ?? false });
}
