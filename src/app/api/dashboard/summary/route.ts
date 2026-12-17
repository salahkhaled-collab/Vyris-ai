import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { myCalendarTasksWhere } from "@/lib/task-calendar";
import { countPending } from "@/lib/email-tasks-server";
import { safeTimeZone } from "@/lib/calendar";
import { dayIn } from "@/lib/commitments";

export const dynamic = "force-dynamic";

const DAY = 86_400_000;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const user = await prisma.user.findUnique({ where: { id: scope.userId }, select: { timeZone: true } });
  const today = new Date(`${dayIn(new Date(), safeTimeZone(user?.timeZone))}T00:00:00.000Z`);
  const open = { ...myCalendarTasksWhere(scope), status: { not: "DONE" as const } };

  const [review, overdue, dueToday, unread] = await Promise.all([
    countPending(scope),
    prisma.task.count({ where: { ...open, dueDate: { lt: today } } }),
    prisma.task.count({ where: { ...open, dueDate: { gte: today, lt: new Date(today.getTime() + DAY) } } }),
    prisma.notification.count({
      where: { userId: scope.userId, readAt: null, OR: [{ workspaceId: scope.workspaceId }, { workspaceId: null }] },
    }),
  ]);
  return NextResponse.json({ review, overdue, dueToday, unread });
}
