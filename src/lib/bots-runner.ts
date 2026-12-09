import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getScopeForWorkspace } from "@/lib/task-access";
import { runAssistantTurn } from "@/lib/ai/assistant";
import { safeTimeZone } from "@/lib/calendar";
import { isBotRunDue, scheduleOf } from "@/lib/bot-schedule";
import { sendToUser } from "@/lib/push-server";

const REPLY_MAX = 8000;
export const MAX_RUNS_PER_HOUR = 10;
const KEEP_RUNS = 30;
export const QUEUED = "Queued";
const STARTED = "Running";
export const STUCK_AFTER_MS = 10 * 60_000;

const DEFAULT_TASK = "Do your job now for today and report briefly. Propose any changes for approval.";

async function claimAndQueue(bot: { id: string; ownerId: string; workspaceId: string; lastRunAt: Date | null }, now: Date): Promise<string | null> {
  const r = await prisma.bot.updateMany({ where: { id: bot.id, lastRunAt: bot.lastRunAt }, data: { lastRunAt: now } });
  if (r.count !== 1) return null;
  const run = await prisma.botRun.create({
    data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status: "RUNNING", reply: QUEUED },
    select: { id: true },
  });
  return run.id;
}

export async function queueDueBots(now: Date): Promise<{ due: number; queued: string[] }> {
  const bots = await prisma.bot.findMany({
    where: { scheduleKind: { not: null } },
    orderBy: { lastRunAt: { sort: "asc", nulls: "first" } },
    select: {
      id: true,
      ownerId: true,
      workspaceId: true,
      scheduleKind: true,
      scheduleHour: true,
      scheduleDay: true,
      scheduleTask: true,
      lastRunAt: true,
      owner: { select: { timeZone: true } },
    },
    take: 2000,
  });
  const due = bots.filter((b) => isBotRunDue(scheduleOf(b), now, safeTimeZone(b.owner.timeZone), b.lastRunAt));
  const queued: string[] = [];
  for (const b of due) {
    if (queued.length >= MAX_RUNS_PER_HOUR) break;
    const id = await claimAndQueue(b, now);
    if (id) queued.push(id);
  }
  return { due: due.length, queued };
}

export async function runBotNow(bot: { id: string; ownerId: string; workspaceId: string }): Promise<{ id: string; status: string }> {
  const run = await prisma.botRun.create({
    data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status: "RUNNING", reply: QUEUED },
    select: { id: true },
  });
  return executeRun(run.id);
}

export async function executeRun(runId: string): Promise<{ id: string; status: string }> {
  const taken = await prisma.botRun.updateMany({ where: { id: runId, status: "RUNNING", reply: QUEUED }, data: { reply: STARTED } });
  if (taken.count !== 1) return { id: runId, status: "ALREADY_TAKEN" };
  const run = await prisma.botRun.findUnique({
    where: { id: runId },
    select: { id: true, bot: { select: { id: true, name: true, ownerId: true, workspaceId: true, scheduleTask: true } } },
  });
  if (!run) return { id: runId, status: "MISSING" };
  const bot = run.bot;

  let status = "SUCCESS";
  let reply = "";
  let actions: unknown[] = [];
  const scope = await getScopeForWorkspace(bot.ownerId, bot.workspaceId);
  if (!scope) {
    status = "SKIPPED";
    reply = "The bot's owner is no longer in this workspace.";
  } else {
    try {
      const turn = await runAssistantTurn({ userId: bot.ownerId, text: bot.scheduleTask || DEFAULT_TASK, history: [], page: null, botId: bot.id, scope });
      reply = turn.reply.slice(0, REPLY_MAX);
      actions = turn.pendingActions;
    } catch (err) {
      status = "FAILED";
      reply = /status 429|rate.?limit/i.test(String(err))
        ? "The AI plan's per-minute limit was reached. The bot will try again on its next run, or press Run now."
        : "The bot couldn't finish this run. Try Run now, or check its instructions.";
      console.error(`[bots] run failed for bot ${bot.id}:`, err);
    }
  }
  await prisma.botRun.update({ where: { id: run.id }, data: { status, reply, actions: actions as Prisma.InputJsonValue } });
  await pruneRuns(bot.id).catch(() => null);
  await sendToUser(bot.ownerId, {
    title: `${bot.name} finished`,
    body: status === "SUCCESS" && actions.length ? `${actions.length} change${actions.length === 1 ? "" : "s"} waiting for your approval` : reply.slice(0, 140),
    url: "/bots",
    tag: `bot-${bot.id}`,
  }).catch(() => null);
  return { id: run.id, status };
}

export async function pruneRuns(botId: string): Promise<void> {
  const old = await prisma.botRun.findMany({
    where: { botId, status: { not: "RUNNING" } },
    orderBy: { createdAt: "desc" },
    skip: KEEP_RUNS,
    select: { id: true, actions: true, handled: true },
  });
  const removable = old.filter((r) => !hasOpenProposals(r.actions, r.handled)).map((r) => r.id);
  if (removable.length) await prisma.botRun.deleteMany({ where: { id: { in: removable } } });
}

export function hasOpenProposals(actions: unknown, handled: unknown): boolean {
  const ids = Array.isArray(actions) ? actions.map((a) => (a as { id?: unknown })?.id).filter((x): x is string => typeof x === "string") : [];
  const done = handled && typeof handled === "object" ? (handled as Record<string, unknown>) : {};
  return ids.some((id) => !done[id]);
}
