import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { ownedFilter, scopeFilter, type Scope } from "@/lib/ai/scope";
import { taskAccessWhere } from "@/lib/task-access";
import { safeTimeZone } from "@/lib/calendar";
import { dayIn } from "@/lib/commitments";
import { todaysMeetings, unansweredFor } from "@/lib/morning-brief-server";
import { actionDetails, describeAction, normalizeActionInput, type PendingAction } from "@/lib/ai/actions";
import { BOT_TEMPLATES } from "@/lib/bots";
import {
  DEFAULT_SCHEDULES,
  RULE_BOTS,
  addDays,
  inboxReport,
  meetingReport,
  plannerReport,
  promiseReport,
  weeklyReport,
  type RuleBotId,
  type RuleResult,
  type WeeklyProject,
} from "@/lib/bots-rules";

const CALENDAR_TIMEOUT_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

function openPromises(scope: Scope) {
  return prisma.commitment.findMany({
    where: { ...ownedFilter(scope), status: "OPEN" },
    select: { text: true, counterpart: true, direction: true, dueDate: true },
    take: 200,
  });
}

function activeProjects(scope: Scope) {
  return prisma.project.findMany({
    where: { ...scopeFilter(scope), status: "ACTIVE" },
    select: { id: true, title: true, createdAt: true },
    orderBy: { updatedAt: "desc" },
    take: 30,
  });
}

async function weekly(scope: Scope, now: Date, timeZone: string): Promise<RuleResult> {
  const projects = await activeProjects(scope);
  if (!projects.length) return weeklyReport([]);
  const today = dayIn(now, timeZone);
  const nextWeek = addDays(today, 7);
  const weekAgo = new Date(now.getTime() - 7 * 86_400_000);
  const tasks = await prisma.task.findMany({
    where: {
      ...taskAccessWhere(scope),
      projectId: { in: projects.map((p) => p.id) },
      OR: [{ status: { not: "DONE" } }, { completedAt: { gte: weekAgo } }],
    },
    select: { title: true, status: true, dueDate: true, completedAt: true, projectId: true },
    take: 1000,
  });
  const rows: WeeklyProject[] = projects.map((p) => {
    const mine = tasks.filter((t) => t.projectId === p.id);
    const open = mine.filter((t) => t.status !== "DONE");
    const dated = open.filter((t) => t.dueDate).map((t) => ({ title: t.title, day: (t.dueDate as Date).toISOString().slice(0, 10) }));
    return {
      title: p.title,
      done: mine.filter((t) => t.status === "DONE").map((t) => t.title),
      inProgress: open.filter((t) => t.status === "IN_PROGRESS").map((t) => t.title),
      blocked: open.filter((t) => t.status === "BLOCKED").map((t) => t.title),
      overdue: dated.filter((t) => t.day < today),
      dueNext: dated.filter((t) => t.day >= today && t.day <= nextWeek),
    };
  });
  return weeklyReport(rows);
}

async function meeting(scope: Scope, now: Date, timeZone: string): Promise<RuleResult> {
  const [projects, promises] = await Promise.all([activeProjects(scope), openPromises(scope)]);
  const meetings = await withTimeout(todaysMeetings(scope.userId, timeZone, now, projects).catch(() => null), CALENDAR_TIMEOUT_MS);
  const titles = [...new Set((meetings ?? []).map((m) => m.project).filter((t): t is string => !!t))];
  const ids = projects.filter((p) => titles.includes(p.title)).map((p) => p.id);
  const tasks = ids.length
    ? await prisma.task.findMany({
        where: { ...taskAccessWhere(scope), projectId: { in: ids }, status: { not: "DONE" } },
        select: { title: true, project: { select: { title: true } } },
        orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }],
        take: 200,
      })
    : [];
  const openTasks: Record<string, string[]> = {};
  for (const t of tasks) (openTasks[t.project.title] ??= []).push(t.title);
  return meetingReport({ meetings, openTasks, promises }, timeZone);
}

async function planner(scope: Scope, now: Date, timeZone: string): Promise<RuleResult> {
  const projects = await prisma.project.findMany({
    where: { ...scopeFilter(scope), status: "ACTIVE" },
    select: {
      id: true,
      title: true,
      createdAt: true,
      _count: { select: { tasks: true } },
      tasks: { where: { status: { not: "DONE" }, dueDate: null }, select: { id: true }, take: 50 },
    },
    take: 30,
  });
  return plannerReport(
    projects.map((p) => ({ id: p.id, title: p.title, createdAt: p.createdAt, totalTasks: p._count.tasks, undatedOpen: p.tasks.length })),
    now,
    timeZone
  );
}

export async function ruleBotResult(template: RuleBotId, scope: Scope, now: Date): Promise<RuleResult> {
  const user = await prisma.user.findUnique({ where: { id: scope.userId }, select: { timeZone: true } });
  const timeZone = safeTimeZone(user?.timeZone);
  switch (template) {
    case "promise":
      return promiseReport(await openPromises(scope), now, timeZone);
    case "inbox":
      return inboxReport(await unansweredFor(scope.userId, now));
    case "weekly":
      return weekly(scope, now, timeZone);
    case "meeting":
      return meeting(scope, now, timeZone);
    case "planner":
      return planner(scope, now, timeZone);
  }
}

export async function runRuleBot(
  template: RuleBotId,
  scope: Scope,
  now: Date = new Date()
): Promise<{ reply: string; empty: boolean; pendingActions: PendingAction[] }> {
  const result = await ruleBotResult(template, scope, now);
  const pendingActions: PendingAction[] = [];
  for (const p of result.proposals) {
    const normalized = normalizeActionInput(p.tool, p.input);
    if (!normalized.ok) continue;
    pendingActions.push({
      id: `rule-${randomUUID()}`,
      tool: p.tool,
      input: normalized.input,
      summary: await describeAction(p.tool, normalized.input, scope),
      details: actionDetails(normalized.input),
    });
  }
  return { reply: result.reply, empty: result.empty, pendingActions };
}

export async function seedDefaultBots(userId: string, workspaceId: string, only?: readonly string[]): Promise<number> {
  const now = new Date();
  const claim = await prisma.user.updateMany({ where: { id: userId, botsSeededAt: null }, data: { botsSeededAt: now } });
  if (claim.count !== 1) return 0;
  try {
    return await createMissingBots(userId, workspaceId, now, only);
  } catch (err) {
    await prisma.user.update({ where: { id: userId }, data: { botsSeededAt: null } }).catch(() => null);
    throw err;
  }
}

async function createMissingBots(userId: string, workspaceId: string, now: Date, only?: readonly string[]): Promise<number> {
  const existing = await prisma.bot.findMany({ where: { ownerId: userId, workspaceId, template: { in: [...RULE_BOTS] } }, select: { template: true } });
  const have = new Set(existing.map((b) => b.template));
  const missing = BOT_TEMPLATES.filter((t) => (RULE_BOTS as readonly string[]).includes(t.id) && !have.has(t.id) && (!only || only.includes(t.id)));
  if (missing.length) {
    await prisma.bot.createMany({
      data: missing.map((t) => {
        const s = DEFAULT_SCHEDULES[t.id as RuleBotId];
        return {
          workspaceId,
          ownerId: userId,
          name: t.name,
          description: t.description,
          instructions: t.instructions,
          areas: t.areas,
          template: t.id,
          scheduleKind: s.kind,
          scheduleHour: s.hour,
          scheduleDay: s.day,
          scheduleTask: t.description,
          lastRunAt: now,
        };
      }),
    });
  }
  return missing.length;
}

export async function seedPendingUsers(limit = 20): Promise<number> {
  const users = await prisma.user.findMany({
    where: { botsSeededAt: null, onboarded: true, activeWorkspaceId: { not: null } },
    select: { id: true, activeWorkspaceId: true },
    take: limit,
  });
  let seeded = 0;
  for (const u of users) {
    try {
      await seedDefaultBots(u.id, u.activeWorkspaceId as string);
      seeded++;
    } catch (err) {
      console.error(`[bots] seeding failed for user ${u.id}:`, err);
    }
  }
  return seeded;
}
