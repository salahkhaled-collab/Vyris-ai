import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { syncTasksToCalendar } from "@/lib/task-calendar";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { getScopeForWorkspace, taskAccessWhere } from "@/lib/task-access";
import { overdueCutoff } from "@/lib/attention";
import { loadAttention } from "@/lib/attention-server";
import { loadRiskSignals } from "@/lib/risk-signals-server";
import { getGoogleAccessToken } from "@/lib/google-token";
import { buildRawMessage, getMailboxAddress } from "@/lib/gmail";
import { loadBrief } from "@/lib/morning-brief-server";
import { briefEmail } from "@/lib/morning-brief";
import { sendEmail } from "@/lib/email";
import { emailHtml } from "@/lib/email-format";
import { getOutlookMailboxAddress, withMicrosoftToken } from "@/lib/microsoft";
import { graphOk, sendOutlookMail } from "@/lib/outlook-write";
import { dayKey, parseAction, renderTitle, weekKey, type RuleAction, type TriggerKey } from "./rules";
import { overdueEmail, taskEventEmail, weeklyEmail } from "./messages";

const MAX_OVERDUE_PER_RULE = 20;
const APP_URL = process.env.NEXTAUTH_URL || "https://vyris.vercel.app";

export interface TaskEventTask {
  id: string;
  title: string;
  projectId: string;
  projectTitle: string;
  ownerId: string;
  blockedReason?: string | null;
  dueDate?: Date | string | null;
}

type RuleRow = { id: string; ownerId: string; workspaceId: string | null; trigger: string; action: string };

const NOT_A_MEMBER: Outcome = { status: "SKIPPED", detail: "The rule owner is no longer in this workspace." };
type Outcome = { status: "SUCCESS" | "FAILED" | "SKIPPED"; detail: string };

const RUNNING = "Running...";
export const STALE_CLAIM_MS = 10 * 60_000;

async function claimRun(ruleId: string, dedupeKey: string, now: Date = new Date()): Promise<string | null> {
  try {
    const run = await prisma.automationRun.create({
      data: { ruleId, dedupeKey, status: "SKIPPED", detail: RUNNING },
      select: { id: true },
    });
    return run.id;
  } catch (err: unknown) {
    if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002")) throw err;
    const existing = await prisma.automationRun.findFirst({
      where: { ruleId, dedupeKey, detail: RUNNING, createdAt: { lt: new Date(now.getTime() - STALE_CLAIM_MS) } },
      select: { id: true, createdAt: true },
    });
    if (!existing) return null;
    const taken = await prisma.automationRun.updateMany({
      where: { id: existing.id, detail: RUNNING, createdAt: existing.createdAt },
      data: { createdAt: now },
    });
    return taken.count === 1 ? existing.id : null;
  }
}

async function finishRun(runId: string, outcome: Outcome): Promise<void> {
  await prisma.automationRun.update({
    where: { id: runId },
    data: { status: outcome.status, detail: outcome.detail.slice(0, 500) },
  });
}

async function runOnce(rule: RuleRow, dedupeKey: string, work: () => Promise<Outcome>): Promise<Outcome | null> {
  const runId = await claimRun(rule.id, dedupeKey);
  if (!runId) return null;
  let outcome: Outcome;
  try {
    outcome = await work();
  } catch (err: unknown) {
    console.error(`[automation] rule ${rule.id} failed:`, err);
    outcome = { status: "FAILED", detail: err instanceof Error ? err.message : "Unexpected error" };
  }
  await finishRun(runId, outcome).catch((e: unknown) => console.error("[automation] could not record run:", e));
  return outcome;
}

async function sendViaGmail(accessToken: string, subject: string, body: string): Promise<{ sent: string } | "unauthorized" | "failed"> {
  const mailbox = await getMailboxAddress(accessToken);
  if (!mailbox) {
    const probe = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    return probe?.status === 401 ? "unauthorized" : "failed";
  }
  const res = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    signal: AbortSignal.timeout(10_000),
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ raw: buildRawMessage({ to: mailbox, subject, body, html: emailHtml(subject, body) }) }),
  });
  if (res.ok) return { sent: mailbox };
  console.error("[automation] Gmail send failed:", res.status, await res.text().catch(() => ""));
  return res.status === 401 ? "unauthorized" : "failed";
}

async function sendViaOutlook(userId: string, subject: string, body: string): Promise<string | null> {
  try {
    const r = await withMicrosoftToken(userId, "send", async (token) => {
      const to = await getOutlookMailboxAddress(token);
      if (!to) return null;
      return graphOk(await sendOutlookMail(token, { to, subject, text: body, html: emailHtml(subject, body) })) ? to : null;
    });
    return "value" in r ? r.value : null;
  } catch (err) {
    console.error("[automation] Outlook send failed:", err);
    return null;
  }
}

export async function emailOwner(userId: string, subject: string, body: string): Promise<Outcome> {
  const { accessToken } = await getGoogleAccessToken(userId, "gmail_send");
  if (accessToken) {
    let result = await sendViaGmail(accessToken, subject, body);
    if (result === "unauthorized") {
      const retry = await getGoogleAccessToken(userId, "gmail_send", { forceRefresh: true });
      if (retry.accessToken) result = await sendViaGmail(retry.accessToken, subject, body);
    }
    if (typeof result === "object") return { status: "SUCCESS", detail: `Emailed ${result.sent}` };
  }
  const viaOutlook = await sendViaOutlook(userId, subject, body);
  if (viaOutlook) return { status: "SUCCESS", detail: `Emailed ${viaOutlook}` };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  if (!user?.email) return { status: "FAILED", detail: "No email address to send to." };
  const result = await sendEmail({ to: user.email, subject, html: emailHtml(subject, body), text: body });
  return result.sent
    ? { status: "SUCCESS", detail: `Emailed ${user.email}` }
    : { status: "FAILED", detail: `Couldn't send email: ${result.reason ?? "unknown error"}. Connect Gmail on the Inbox page.` };
}

async function createFollowUp(rule: RuleRow, action: Extract<RuleAction, { type: "create_task" }>, task: TaskEventTask): Promise<Outcome> {
  const scope = await getScopeForWorkspace(rule.ownerId, rule.workspaceId);
  if (!scope) return NOT_A_MEMBER;
  const project = await prisma.project.findFirst({
    where: { id: task.projectId, ...scopeFilter(scope) },
    select: { id: true },
  });
  if (!project) return { status: "FAILED", detail: `No access to project "${task.projectTitle}".` };
  const title = renderTitle(action.title, { task: task.title, project: task.projectTitle });
  const dueDate = new Date(Date.now() + action.dueInDays * 86_400_000);
  dueDate.setUTCHours(0, 0, 0, 0);
  const created = await prisma.task.create({ data: { title, projectId: project.id, ownerId: rule.ownerId, dueDate }, select: { id: true } });
  await syncTasksToCalendar([created.id]);
  return { status: "SUCCESS", detail: `Created task "${title}"` };
}

async function runTaskAction(rule: RuleRow, action: RuleAction, kind: TriggerKey, task: TaskEventTask): Promise<Outcome> {
  if (action.type === "create_task") return createFollowUp(rule, action, task);
  const email =
    kind === "task_overdue"
      ? overdueEmail(
          {
            title: task.title,
            projectTitle: task.projectTitle,
            dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : null,
          },
          APP_URL
        )
      : taskEventEmail(kind === "task_done" ? "task_done" : "task_blocked", task, APP_URL);
  return emailOwner(rule.ownerId, email.subject, email.body);
}

export async function emitTaskEvent(kind: "task_blocked" | "task_done", task: TaskEventTask, now: Date = new Date()): Promise<void> {
  try {
    const project = await prisma.project.findUnique({ where: { id: task.projectId }, select: { ownerId: true, workspaceId: true } });
    const owners = Array.from(new Set([task.ownerId, project?.ownerId].filter((v): v is string => Boolean(v))));
    const rules = await prisma.automationRule.findMany({
      where: { ownerId: { in: owners }, workspaceId: project?.workspaceId ?? "", status: "ACTIVE", trigger: kind },
      select: { id: true, ownerId: true, workspaceId: true, trigger: true, action: true },
      take: 50,
    });
    for (const rule of rules) {
      const action = parseAction(rule.action);
      if (!action) continue;
      await runOnce(rule, `${kind}:${task.id}:${dayKey(now)}`, () => runTaskAction(rule, action, kind, task));
    }
  } catch (err: unknown) {
    console.error("[automation] task event failed:", err);
  }
}

async function runOverdueRule(rule: RuleRow, action: RuleAction, scope: Scope, now: Date): Promise<number> {
  const tasks = await prisma.task.findMany({
    where: {
      ...taskAccessWhere(scope),
      status: { notIn: ["DONE", "BLOCKED"] },
      dueDate: { lt: overdueCutoff(now) },
    },
    select: { id: true, title: true, projectId: true, ownerId: true, dueDate: true, project: { select: { title: true } } },
    orderBy: { dueDate: "asc" },
    take: MAX_OVERDUE_PER_RULE,
  });
  let fired = 0;
  for (const t of tasks) {
    const task: TaskEventTask = { ...t, projectTitle: t.project.title };
    const key = `task_overdue:${t.id}:${t.dueDate ? dayKey(t.dueDate) : "none"}`;
    if (await runOnce(rule, key, () => runTaskAction(rule, action, "task_overdue", task))) fired += 1;
  }
  return fired;
}

async function digestOutcome(rule: RuleRow, _scope: Scope, now: Date): Promise<Outcome> {
  const { brief, timeZone } = await loadBrief(rule.ownerId, now, { withInbox: true });
  const email = briefEmail(brief, now, timeZone, APP_URL);
  return emailOwner(rule.ownerId, email.subject, email.body);
}

async function weeklyOutcome(rule: RuleRow, scope: Scope, now: Date): Promise<Outcome> {
  const since = new Date(now.getTime() - 7 * 86_400_000);
  const [completed, report, signals] = await Promise.all([
    prisma.task.findMany({
      where: { ...taskAccessWhere(scope), status: "DONE", updatedAt: { gte: since } },
      select: { title: true, project: { select: { title: true } } },
      orderBy: { updatedAt: "desc" },
      take: 30,
    }),
    loadAttention(scope, now),
    loadRiskSignals(scope, now),
  ]);
  const email = weeklyEmail(
    { completed: completed.map((t) => ({ title: t.title, projectTitle: t.project.title })), report, signals },
    weekKey(now),
    APP_URL
  );
  return emailOwner(rule.ownerId, email.subject, email.body);
}

export async function runScheduledRule(rule: RuleRow, now: Date, force = false): Promise<Outcome | null> {
  const action = parseAction(rule.action);
  if (!action) return { status: "SKIPPED", detail: "Old text rule: recreate it to make it run." };
  const scope = await getScopeForWorkspace(rule.ownerId, rule.workspaceId);
  if (!scope) return NOT_A_MEMBER;
  const suffix = force ? `manual:${now.getTime()}` : "";

  switch (rule.trigger) {
    case "task_overdue": {
      const fired = await runOverdueRule(rule, action, scope, now);
      return { status: "SUCCESS", detail: fired === 0 ? "No newly overdue tasks." : `Handled ${fired} overdue task${fired === 1 ? "" : "s"}.` };
    }
    case "daily_digest":
      return runOnce(rule, suffix || `daily_digest:${dayKey(now)}`, () => digestOutcome(rule, scope, now));
    case "weekly_report":
      return runOnce(rule, suffix || `weekly_report:${weekKey(now)}`, () => weeklyOutcome(rule, scope, now));
    default:
      return { status: "SKIPPED", detail: "This rule runs instantly, not on a schedule." };
  }
}

const CRON_CONCURRENCY = 5;
export const CRON_BUDGET_MS = 45_000;

export async function runScheduled(
  now: Date = new Date(),
  budgetMs: number = CRON_BUDGET_MS
): Promise<{ rules: number; failed: number; notReached: number }> {
  const started = Date.now();
  const triggers = ["task_overdue", "daily_digest", ...(now.getUTCDay() === 1 ? ["weekly_report"] : [])];
  const rules = await prisma.automationRule.findMany({
    where: { status: "ACTIVE", trigger: { in: triggers } },
    select: { id: true, ownerId: true, workspaceId: true, trigger: true, action: true },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  const shift = rules.length ? Math.floor(now.getTime() / 86_400_000) % rules.length : 0;
  const ordered = [...rules.slice(shift), ...rules.slice(0, shift)];
  let failed = 0;
  let next = 0;
  let notReached = 0;
  async function worker(): Promise<void> {
    while (next < rules.length) {
      if (Date.now() - started > budgetMs) {
        notReached = rules.length - next;
        next = rules.length;
        return;
      }
      const rule = ordered[next++];
      try {
        const outcome = await runScheduledRule(rule, now);
        if (outcome?.status === "FAILED") failed += 1;
      } catch (err: unknown) {
        failed += 1;
        console.error(`[automation] scheduled rule ${rule.id} crashed:`, err);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CRON_CONCURRENCY, rules.length) }, () => worker()));
  if (notReached > 0) console.error(`[automation] time budget reached: ${notReached} rule(s) not run today`);
  return { rules: rules.length, failed, notReached };
}

export async function afterTaskStatusChange(taskId: string, previous: string, next: string): Promise<void> {
  if (previous === next || (next !== "BLOCKED" && next !== "DONE")) return;
  try {
    const t = await prisma.task.findUnique({
      where: { id: taskId },
      select: { id: true, title: true, projectId: true, ownerId: true, blockedReason: true, dueDate: true, project: { select: { title: true } } },
    });
    if (!t) return;
    await emitTaskEvent(next === "BLOCKED" ? "task_blocked" : "task_done", { ...t, projectTitle: t.project.title });
  } catch (err: unknown) {
    console.error("[automation] status hook failed:", err);
  }
}
