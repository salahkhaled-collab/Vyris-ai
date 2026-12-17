import { prisma } from "@/lib/prisma";
import { sendToUser } from "@/lib/push-server";
import { PUSH_KINDS, type NotifyKind } from "@/lib/push";

export { NOTIFY_KINDS, PUSH_KINDS, type NotifyKind } from "@/lib/push";

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

export function parseMuted(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.some((k) => typeof k !== "string" || !PUSH_KINDS.includes(k as NotifyKind))) return null;
  return [...new Set(v as string[])];
}

export async function notify(
  userId: string,
  workspaceId: string | null,
  kind: NotifyKind,
  title: string,
  body: string,
  link: string | null,
  dedupeKey?: string
): Promise<boolean> {
  try {
    const n = await prisma.notification.create({
      data: { userId, workspaceId, kind, title: clip(title, 200), body: clip(body, 500), link, dedupeKey: dedupeKey ?? null },
      select: { id: true },
    });
    if (PUSH_KINDS.includes(kind)) {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { pushMuted: true } });
      if (user && !user.pushMuted.includes(kind)) {
        await sendToUser(userId, { title: clip(title, 80), body: clip(body, 140), url: link ?? "/dashboard", tag: `vyris-${kind}-${n.id}` }, { record: false });
      }
    }
    return true;
  } catch (err) {
    if (typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002") return false;
    console.error(`[notify] ${kind} notification failed:`, err instanceof Error ? err.message : err);
    return false;
  }
}

export function notifyAssigned(actorId: string, workspaceId: string, task: { id: string; title: string }, assigneeId: string | null, previous: string | null = null): Promise<boolean> {
  if (!assigneeId || assigneeId === actorId || assigneeId === previous) return Promise.resolve(false);
  return notify(assigneeId, workspaceId, "assigned", "A task was assigned to you", task.title, `/tasks?task=${encodeURIComponent(task.id)}`);
}

export const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function withDbRetry<T>(label: string, run: () => Promise<T>, delaysMs: number[] = [1000, 3000]): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      const msg = err instanceof Error ? err.message.split("\n").find((l) => l.trim()) ?? err.name : String(err);
      if (attempt >= delaysMs.length) {
        console.error(`[${label}] database unreachable after ${attempt + 1} attempts, giving up: ${msg}`);
        throw err;
      }
      console.error(`[${label}] database unreachable (attempt ${attempt + 1} of ${delaysMs.length + 1}), retrying in ${delaysMs[attempt]}ms: ${msg}`);
      await new Promise((r) => setTimeout(r, delaysMs[attempt]));
    }
  }
}

export async function notifyDueTasks(now: Date, deadline: number): Promise<{ users: number; sent: number }> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const end = new Date(start.getTime() + 86_400_000);
  const tasks = await prisma.task.findMany({
    where: { status: { not: "DONE" }, dueDate: { lt: end }, project: { workspaceId: { not: null } } },
    select: { dueDate: true, ownerId: true, assigneeId: true, project: { select: { workspaceId: true } } },
    take: 5000,
  });
  const groups = new Map<string, { userId: string; workspaceId: string; overdue: number; today: number }>();
  for (const t of tasks) {
    const userId = t.assigneeId ?? t.ownerId;
    const workspaceId = t.project.workspaceId as string;
    const k = `${userId}|${workspaceId}`;
    const g = groups.get(k) ?? { userId, workspaceId, overdue: 0, today: 0 };
    if ((t.dueDate as Date) < start) g.overdue += 1;
    else g.today += 1;
    groups.set(k, g);
  }
  let sent = 0;
  for (const g of groups.values()) {
    if (Date.now() > deadline) break;
    const total = g.overdue + g.today;
    const parts = [g.overdue && `${g.overdue} overdue`, g.today && `${g.today} due today`].filter(Boolean).join(", ");
    if (await notify(g.userId, g.workspaceId, "due", `${total} task${total === 1 ? "" : "s"} need${total === 1 ? "s" : ""} you today`, parts, "/tasks", `due:${g.workspaceId}:${dayKey(now)}`)) sent += 1;
  }
  await prisma.notification.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - 90 * 86_400_000) } } }).catch(() => null);
  return { users: groups.size, sent };
}
