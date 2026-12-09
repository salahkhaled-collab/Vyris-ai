// src/lib/bots-runner.ts
//
// Runs scheduled Vyris Bots (phase 2), from the hourly job or "Run now".
// A run is an ordinary assistant turn as the bot's owner, in the bot's own
// workspace: reads happen, changes are only proposed and saved on the run,
// and nothing changes until the owner approves each proposal on the Bots page.
//
// Flow: the hourly job claims due bots (oldest first) and writes a QUEUED run
// row for each; then every run executes in its own function call
// (/api/cron/bot-run), so one slow AI turn never delays the others. A run row
// exists before any work starts, so a run that is cut off still shows up
// (as "didn't finish") instead of silently skipping the day.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getScopeForWorkspace } from "@/lib/task-access";
import { runAssistantTurn } from "@/lib/ai/assistant";
import { safeTimeZone } from "@/lib/calendar";
import { isBotRunDue, scheduleOf } from "@/lib/bot-schedule";
import { sendToUser } from "@/lib/push-server";

const REPLY_MAX = 8000;
/** Runs started per hourly job (each in its own call); the rest wait for the next hour, oldest first. */
export const MAX_RUNS_PER_HOUR = 10;
const KEEP_RUNS = 30;
export const QUEUED = "Queued";
const STARTED = "Running";
/** A run still RUNNING after this long was cut off. */
export const STUCK_AFTER_MS = 10 * 60_000;

const DEFAULT_TASK = "Do your job now for today and report briefly. Propose any changes for approval.";

/** Claim one bot for this hour (only one job can move lastRunAt from the value read) and queue its run. */
async function claimAndQueue(bot: { id: string; ownerId: string; workspaceId: string; lastRunAt: Date | null }, now: Date): Promise<string | null> {
  const r = await prisma.bot.updateMany({ where: { id: bot.id, lastRunAt: bot.lastRunAt }, data: { lastRunAt: now } });
  if (r.count !== 1) return null;
  const run = await prisma.botRun.create({
    data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status: "RUNNING", reply: QUEUED },
    select: { id: true },
  });
  return run.id;
}

/** The hourly job: queue due bots, oldest run first. Returns the queued run ids. */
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

/** "Run now": queue a run of my bot and execute it in this call. */
export async function runBotNow(bot: { id: string; ownerId: string; workspaceId: string }): Promise<{ id: string; status: string }> {
  const run = await prisma.botRun.create({
    data: { botId: bot.id, workspaceId: bot.workspaceId, userId: bot.ownerId, status: "RUNNING", reply: QUEUED },
    select: { id: true },
  });
  return executeRun(run.id);
}

/**
 * Execute a queued run once. Taking the run moves its reply from "Queued" to
 * "Running" in one update, so a repeated call can't run it twice. Never throws.
 */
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
  // Tell the owner (only if they turned notifications on); failures here don't matter.
  await sendToUser(bot.ownerId, {
    title: `${bot.name} finished`,
    body: status === "SUCCESS" && actions.length ? `${actions.length} change${actions.length === 1 ? "" : "s"} waiting for your approval` : reply.slice(0, 140),
    url: "/bots",
    tag: `bot-${bot.id}`,
  }).catch(() => null);
  return { id: run.id, status };
}

/** Keep the log short, but never drop a run that still has proposals nobody approved or dismissed. */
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

/** True when some saved proposal is neither approved nor dismissed. */
export function hasOpenProposals(actions: unknown, handled: unknown): boolean {
  const ids = Array.isArray(actions) ? actions.map((a) => (a as { id?: unknown })?.id).filter((x): x is string => typeof x === "string") : [];
  const done = handled && typeof handled === "object" ? (handled as Record<string, unknown>) : {};
  return ids.some((id) => !done[id]);
}
