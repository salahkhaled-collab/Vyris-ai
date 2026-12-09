// src/lib/bots-runner.ts
//
// Runs scheduled Vyris Bots (phase 2), from the hourly job or "Run now".
// A run is an ordinary assistant turn as the bot's owner, in the bot's own
// workspace: reads happen, changes are only proposed and saved on the run,
// and nothing changes until the owner approves each proposal on the Bots page.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getScopeForWorkspace } from "@/lib/task-access";
import { runAssistantTurn } from "@/lib/ai/assistant";
import { safeTimeZone } from "@/lib/calendar";
import { isBotRunDue, scheduleOf } from "@/lib/bot-schedule";
import { sendToUser } from "@/lib/push-server";

const REPLY_MAX = 8000;
/** Runs at the same time: the AI plan limits tokens per minute. */
const WORKERS = 2;
/** A run takes up to ~40 s; don't start one that can't finish inside the job. */
const MIN_RUN_MS = 42_000;
const KEEP_RUNS = 30;

type BotRow = { id: string; name: string; ownerId: string; workspaceId: string; scheduleTask: string | null; lastRunAt: Date | null };

/**
 * Claim the run for this bot so two jobs never run it twice: only one update
 * can move lastRunAt from the value we read.
 */
async function claim(bot: BotRow, now: Date): Promise<boolean> {
  const r = await prisma.bot.updateMany({ where: { id: bot.id, lastRunAt: bot.lastRunAt }, data: { lastRunAt: now } });
  return r.count === 1;
}

/** One run. Never throws: failures are saved on the run log. */
export async function runBotOnce(bot: BotRow, task: string): Promise<{ id: string; status: string }> {
  const scope = await getScopeForWorkspace(bot.ownerId, bot.workspaceId);
  if (!scope) {
    return prisma.botRun.create({
      data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status: "SKIPPED", reply: "The bot's owner is no longer in this workspace." },
      select: { id: true, status: true },
    });
  }
  let status = "SUCCESS";
  let reply = "";
  let actions: unknown[] = [];
  try {
    const turn = await runAssistantTurn({ userId: bot.ownerId, text: task, history: [], page: null, botId: bot.id, scope });
    reply = turn.reply.slice(0, REPLY_MAX);
    actions = turn.pendingActions;
  } catch (err) {
    status = "FAILED";
    reply = /status 429|rate.?limit/i.test(String(err))
      ? "The AI plan's per-minute limit was reached. The bot will try again on its next run, or press Run now."
      : "The bot couldn't finish this run. Try Run now, or check its instructions.";
    console.error(`[bots] run failed for bot ${bot.id}:`, err);
  }
  const run = await prisma.botRun.create({
    data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status, reply, actions: actions as Prisma.InputJsonValue },
    select: { id: true, status: true },
  });
  // Keep the log short.
  const old = await prisma.botRun.findMany({ where: { botId: bot.id }, orderBy: { createdAt: "desc" }, skip: KEEP_RUNS, select: { id: true } });
  if (old.length) await prisma.botRun.deleteMany({ where: { id: { in: old.map((o) => o.id) } } });
  // Tell the owner (only if they turned notifications on); failures here don't matter.
  await sendToUser(bot.ownerId, {
    title: `${bot.name} finished`,
    body: status === "SUCCESS" ? (actions.length ? `${actions.length} change${actions.length === 1 ? "" : "s"} waiting for your approval` : reply.slice(0, 140)) : reply.slice(0, 140),
    url: "/bots",
    tag: `bot-${bot.id}`,
  }).catch(() => null);
  return run;
}

/** Due scheduled bots, run until the job's deadline. */
export async function runScheduledBots(now: Date, deadline: number): Promise<{ due: number; ran: number; left: number }> {
  const bots = await prisma.bot.findMany({
    where: { scheduleKind: { not: null } },
    select: {
      id: true,
      name: true,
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
  let next = 0;
  let ran = 0;
  async function worker() {
    while (next < due.length && deadline - Date.now() >= MIN_RUN_MS) {
      const b = due[next++];
      if (!(await claim(b, now))) continue; // another job took it
      await runBotOnce(b, b.scheduleTask ?? "");
      ran++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(WORKERS, due.length) }, () => worker()));
  return { due: due.length, ran, left: due.length - next };
}
