import { prisma } from "@/lib/prisma";
import type { Scope } from "@/lib/ai/scope";
import { driverFor, type CalendarEvent, type Driver, type Result } from "@/lib/study-calendar";

const MAX_PER_RUN = 25;
const MAX_FAILURES_IN_A_ROW = 3;
const TIME_BUDGET_MS = 15_000;
const DAY = 86_400_000;

export interface TaskEventInput {
  id: string;
  title: string;
  dueDate: Date;
}

export function taskEventId(taskId: string): string {
  return "t0" + Buffer.from(taskId, "utf8").toString("hex");
}

export function isAllDay(d: Date): boolean {
  return d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0;
}

export function taskEvent(t: TaskEventInput): CalendarEvent & Record<string, unknown> {
  const day = t.dueDate.toISOString().slice(0, 10);
  const allDay = isAllDay(t.dueDate);
  return {
    summary: `Task due: ${t.title}`,
    description: "Added by Vyris from your tasks.",
    start: allDay ? { date: day } : { dateTime: t.dueDate.toISOString() },
    end: allDay
      ? { date: new Date(t.dueDate.getTime() + DAY).toISOString().slice(0, 10) }
      : { dateTime: new Date(t.dueDate.getTime() + 30 * 60_000).toISOString() },
    transparency: "transparent",
    status: "confirmed",
    extendedProperties: { private: { vyrisKind: "task", vyrisTask: t.id } },
  };
}

export function taskSig(event: CalendarEvent): string {
  return JSON.stringify([event.summary, event.start.date ?? event.start.dateTime]);
}

export function holderOf(t: { ownerId: string; assigneeId: string | null }): string {
  return t.assigneeId ?? t.ownerId;
}

export function calendarTaskWhere(userId: string) {
  return {
    OR: [{ assigneeId: userId }, { assigneeId: null, ownerId: userId }],
    project: { workspace: { isDemo: false, members: { some: { userId } } } },
  };
}

export function myCalendarTasksWhere(scope: Scope) {
  return {
    project: { workspaceId: scope.workspaceId },
    OR: [{ assigneeId: scope.userId }, { assigneeId: null, ownerId: scope.userId }],
  };
}

type Row = {
  id: string;
  title: string;
  dueDate: Date | null;
  status: string;
  ownerId: string;
  assigneeId: string | null;
  calendarEventId: string | null;
  calendarSig: string | null;
  calendarUserId: string | null;
  calendarError: string | null;
};

const SELECT = {
  id: true,
  title: true,
  dueDate: true,
  status: true,
  ownerId: true,
  assigneeId: true,
  calendarEventId: true,
  calendarSig: true,
  calendarUserId: true,
  calendarError: true,
} as const;

export type Plan = { action: "put"; event: CalendarEvent; sig: string; isNew: boolean } | { action: "remove" } | { action: "skip" };

export function planFor(t: Row, userId: string, enabled: boolean, inScope: boolean, now: number): Plan {
  const mine = t.calendarUserId === userId && t.calendarSig !== null;
  const wanted = enabled && inScope && holderOf(t) === userId && t.dueDate !== null && t.status !== "DONE";
  if (!wanted) return mine ? { action: "remove" } : { action: "skip" };
  if (t.calendarUserId !== null && t.calendarUserId !== userId && t.calendarSig !== null) return { action: "skip" };
  const event = taskEvent({ id: t.id, title: t.title, dueDate: t.dueDate! });
  const sig = taskSig(event);
  if (mine && t.calendarSig === sig && !t.calendarError) return { action: "skip" };
  if (!mine && t.dueDate!.getTime() < now - DAY) return { action: "skip" };
  return { action: "put", event, sig, isNew: !mine };
}

async function save(id: string, data: { calendarSig?: string | null; calendarEventId?: string | null; calendarUserId?: string | null; calendarError: string | null }) {
  await prisma.task.updateMany({ where: { id }, data });
}

export async function syncTaskCalendar(userId: string, opts: { ids?: string[] } = {}): Promise<{ connected: boolean; added: number; updated: number; removed: number }> {
  const out = { connected: true, added: 0, updated: 0, removed: 0 };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { taskCalendar: true } });
  const enabled = user?.taskCalendar === true;
  const now = Date.now();

  const recent = opts.ids
    ? { id: { in: opts.ids } }
    : !enabled
    ? {}
    : { OR: [{ dueDate: { gte: new Date(now - DAY) } }, { calendarUserId: userId, updatedAt: { gte: new Date(now - 7 * DAY) } }, { calendarUserId: userId, calendarError: { not: null } }] };
  const rows: Row[] = await prisma.task.findMany({
    where: { AND: [recent, { OR: [{ calendarUserId: userId }, ...(enabled ? [{ ...calendarTaskWhere(userId), dueDate: { not: null } }] : [])] }] },
    select: SELECT,
    orderBy: { dueDate: "asc" },
    take: 500,
  });
  if (rows.length === 0) return out;

  const inScope = new Set(
    enabled
      ? (await prisma.task.findMany({ where: { id: { in: rows.map((r) => r.id) }, ...calendarTaskWhere(userId) }, select: { id: true } })).map((r) => r.id)
      : []
  );

  const plans = rows.map((t) => ({ t, plan: planFor(t, userId, enabled, inScope.has(t.id), now) })).filter((p) => p.plan.action !== "skip");
  if (plans.length === 0) return out;

  let driver: Driver | null = null;
  try {
    driver = await driverFor(userId);
  } catch {
    driver = null;
  }
  if (!driver) {
    out.connected = false;
    for (const { t, plan } of plans) if (plan.action === "put") await save(t.id, { calendarError: "Calendar not connected" });
    return out;
  }

  let attempts = 0;
  let failures = 0;
  for (const { t, plan } of plans) {
    if (attempts >= MAX_PER_RUN || failures >= MAX_FAILURES_IN_A_ROW || Date.now() - now > TIME_BUDGET_MS) break;
    attempts++;
    let result: Result;
    try {
      result =
        plan.action === "put"
          ? await driver.put(taskEventId(t.id), plan.event, t.calendarUserId === userId ? t.calendarEventId : null, plan.isNew)
          : await driver.remove(taskEventId(t.id), t.calendarEventId);
    } catch {
      result = { kind: "failed" };
    }

    if (result.kind === "auth" || result.kind === "failed") {
      await save(t.id, { calendarError: result.kind === "auth" ? "Calendar permission missing" : "Calendar update failed" });
      if (result.kind === "auth") {
        out.connected = false;
        return out;
      }
      failures++;
      continue;
    }
    failures = 0;
    if (plan.action === "remove") {
      out.removed++;
      await save(t.id, { calendarSig: null, calendarEventId: null, calendarUserId: null, calendarError: null });
    } else if (plan.action === "put") {
      if (result.kind === "created") out.added++;
      else out.updated++;
      await save(t.id, { calendarSig: plan.sig, calendarEventId: result.eventId ?? t.calendarEventId, calendarUserId: userId, calendarError: null });
    }
  }
  return out;
}

export async function syncTasksToCalendar(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const rows = await prisma.task.findMany({ where: { id: { in: ids } }, select: { ownerId: true, assigneeId: true, calendarUserId: true } });
    const users = new Set<string>();
    for (const r of rows) if (r.calendarUserId) users.add(r.calendarUserId);
    for (const r of rows) users.add(holderOf(r));
    for (const u of users) await syncTaskCalendar(u, { ids }).catch((err) => console.error("[task-calendar] sync failed:", err));
  } catch (err) {
    console.error("[task-calendar] sync failed:", err);
  }
}

export async function removeTaskEvents(tasks: { id: string; calendarEventId: string | null; calendarUserId: string | null; calendarSig: string | null }[]): Promise<void> {
  for (const t of tasks) {
    if (!t.calendarUserId || t.calendarSig === null) continue;
    try {
      const driver = await driverFor(t.calendarUserId);
      if (driver) await driver.remove(taskEventId(t.id), t.calendarEventId);
    } catch (err) {
      console.error("[task-calendar] remove failed:", err);
    }
  }
}

export async function syncDueTaskCalendars(deadline: number): Promise<{ users: number; synced: number }> {
  const [on, holding] = await Promise.all([
    prisma.user.findMany({ where: { taskCalendar: true }, select: { id: true } }),
    prisma.task.findMany({ where: { calendarUserId: { not: null } }, select: { calendarUserId: true }, distinct: ["calendarUserId"] }),
  ]);
  const ids = Array.from(new Set([...on.map((u) => u.id), ...holding.map((t) => t.calendarUserId!)]));
  let synced = 0;
  for (const id of ids) {
    if (Date.now() > deadline) break;
    await syncTaskCalendar(id).then(() => synced++, (err) => console.error("[task-calendar] cron sync failed:", err));
  }
  return { users: ids.length, synced };
}
