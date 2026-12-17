import type { Prisma, TaskPriority } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notify";
import { syncTasksToCalendar } from "@/lib/task-calendar";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { completeWithPythonLlm, pythonLlmConfigured } from "@/lib/ai/python-client";
import { getActiveWorkspace } from "@/lib/workspace";
import { isDemoWorkspace } from "@/lib/demo";
import { logActivity } from "@/lib/activity";
import { consume, DAY, MINUTE } from "@/lib/rate-limit";
import { safeTimeZone } from "@/lib/calendar";
import { dayIn } from "@/lib/commitments";
import { companyHint, matchProjects } from "@/lib/meeting-brief";
import { parseDueDate, PRIORITIES, MAX_TASK_TITLE } from "@/lib/task-input";
import { withGoogleToken } from "@/lib/google-token";
import { getMailboxAddressStrict, getThreadForMessage, listInbox, parseRecipient, type GmailThread, type InboxMessage } from "@/lib/gmail";
import { getOutlookMailboxAddress, getOutlookThreadForMessage, listOutlookInbox, mailSourceFor, withMicrosoftToken } from "@/lib/microsoft";
import { replySubject } from "@/lib/inbox-ai";
import { proposalLimitReached } from "@/lib/billing";
import {
  MAX_EMAILS_PER_RUN,
  SCAN_WINDOW_DAYS,
  emailTasksPrompt,
  emailTasksUserMessage,
  parseEmailProposals,
  pickForScan,
  reviewLink,
  taskDetail,
} from "@/lib/email-tasks";

export const INBOX_PROJECT_TITLE = "Inbox";
const INBOX_LIST = 20;
const DAILY_AI_CALLS = 30;
const CRON_USERS = 20;
const CRON_PARALLEL = 4;
const RESCAN_AFTER_MS = 50 * MINUTE;

type Provider = "gmail" | "outlook";
export interface MailSnapshot {
  provider: Provider;
  mailbox: string | null;
  inbox: InboxMessage[];
}
export interface ScanDeps {
  read(userId: string): Promise<MailSnapshot | null>;
  thread(userId: string, provider: Provider, messageId: string): Promise<GmailThread | null>;
  complete(system: string, user: string): Promise<string>;
}

export const liveDeps: ScanDeps = {
  async read(userId) {
    const provider = await mailSourceFor(userId);
    if (provider === "outlook") {
      const r = await withMicrosoftToken(userId, "mail", (t) => Promise.all([listOutlookInbox(t, INBOX_LIST), getOutlookMailboxAddress(t)]));
      return "error" in r ? null : { provider, inbox: r.value[0], mailbox: r.value[1] };
    }
    if (provider !== "gmail") return null;
    const r = await withGoogleToken(userId, "gmail", (t) => Promise.all([listInbox(t, INBOX_LIST), getMailboxAddressStrict(t)]));
    return "error" in r ? null : { provider, inbox: r.value[0], mailbox: r.value[1] };
  },
  async thread(userId, provider, messageId) {
    const r =
      provider === "outlook"
        ? await withMicrosoftToken(userId, "mail", (t) => getOutlookThreadForMessage(t, messageId))
        : await withGoogleToken(userId, "gmail", (t) => getThreadForMessage(t, messageId));
    return "error" in r ? null : r.value;
  },
  async complete(system, user) {
    const r = await completeWithPythonLlm({ system, messages: [{ role: "user", content: user }], maxTokens: 2_500, timeoutMs: 20_000 });
    return r.text;
  },
};

export type ScanResult = { status: "ok" | "no_mail" | "ai_off" | "limited" | "plan_limit" | "ai_unreadable"; proposed: number };

function isUnique(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "P2002";
}

async function saveState(userId: string, now: Date, newest: Date | null) {
  const prev = await prisma.emailScanState.findUnique({ where: { userId }, select: { newestAt: true } });
  const newestAt = newest && (!prev?.newestAt || newest > prev.newestAt) ? newest : prev?.newestAt ?? null;
  await prisma.emailScanState.upsert({
    where: { userId },
    create: { userId, scannedAt: now, newestAt },
    update: { scannedAt: now, newestAt },
  });
}

export async function scanMailbox(scope: Scope, now = new Date(), deps: ScanDeps = liveDeps): Promise<ScanResult> {
  const { userId } = scope;
  const snap = await deps.read(userId);
  if (!snap) {
    await saveState(userId, now, null);
    return { status: "no_mail", proposed: 0 };
  }
  const state = await prisma.emailScanState.findUnique({ where: { userId }, select: { newestAt: true } });
  const windowStart = new Date(now.getTime() - SCAN_WINDOW_DAYS * DAY);
  const since = state?.newestAt && state.newestAt > windowStart ? state.newestAt : windowStart;
  const seen = await prisma.emailScanItem.findMany({
    where: { userId, provider: snap.provider, messageId: { in: snap.inbox.map((m) => m.id) } },
    select: { messageId: true },
  });
  const { picked, newest } = pickForScan(snap.inbox, new Set(seen.map((s) => s.messageId)), snap.mailbox, since, MAX_EMAILS_PER_RUN);
  if (picked.length === 0) {
    await saveState(userId, now, newest);
    return { status: "ok", proposed: 0 };
  }
  if (deps === liveDeps && !pythonLlmConfigured()) {
    await saveState(userId, now, null);
    return { status: "ai_off", proposed: 0 };
  }
  if (await proposalLimitReached(scope.workspaceId, now)) {
    await saveState(userId, now, null);
    return { status: "plan_limit", proposed: 0 };
  }
  if (!(await consume(`email-scan:${userId}`, DAILY_AI_CALLS, DAY))) {
    await saveState(userId, now, null);
    return { status: "limited", proposed: 0 };
  }

  const threads = await Promise.all(picked.map((m) => deps.thread(userId, snap.provider, m.id).catch(() => null)));
  const mine = (from: string) => {
    const a = parseRecipient(from)?.toLowerCase();
    return Boolean(a && snap.mailbox && a === snap.mailbox.toLowerCase());
  };
  const emails = picked.map((m, i) => {
    const t = threads[i];
    const own = t?.messages.find((x) => x.id === m.id) ?? t?.messages[t.messages.length - 1];
    const lastOther = t ? [...t.messages].reverse().find((x) => parseRecipient(x.from) && !mine(x.from)) : undefined;
    return {
      m,
      body: own?.text || m.snippet,
      replyTo: (lastOther && parseRecipient(lastOther.from)) || parseRecipient(m.fromEmail),
      inReplyTo: lastOther?.messageIdHeader || own?.messageIdHeader || null,
      threadId: t?.threadId ?? m.threadId,
    };
  });

  const [projects, user] = await Promise.all([
    prisma.project.findMany({ where: { ...scopeFilter(scope), status: "ACTIVE" }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 50 }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, timeZone: true } }),
  ]);
  const text = await deps.complete(
    emailTasksPrompt(projects, user?.name ?? null, dayIn(now, safeTimeZone(user?.timeZone))),
    emailTasksUserMessage(emails.map((e) => ({ id: e.m.id, from: e.m.fromEmail || e.m.from, subject: e.m.subject, receivedAt: e.m.timestamp, body: e.body })))
  );
  const parsed = parseEmailProposals(text, picked.map((m) => m.id), projects.map((p) => p.id));
  if (!parsed) {
    console.error("[email-review] unreadable AI reply", { emails: picked.length, chars: text.length });
    return { status: "ai_unreadable", proposed: 0 };
  }

  let proposed = 0;
  let urgent = 0;
  for (const e of emails) {
    const p = parsed[e.m.id] ?? { note: "", tasks: [], reply: null };
    const detail = taskDetail(p.note, e.m.from, e.m.subject, e.body);
    const sender = parseRecipient(e.m.fromEmail) ?? "";
    const guess = matchProjects(projects, `${e.m.subject} ${e.m.from}`, [companyHint(sender)].filter((x): x is string => !!x))[0]?.id ?? null;
    const rows: Prisma.EmailProposalCreateWithoutItemInput[] = p.tasks.map((t) => ({
      kind: "task",
      title: t.title,
      detail,
      dueDate: t.dueDate ? new Date(`${t.dueDate}T00:00:00.000Z`) : null,
      priority: t.priority,
      projectId: t.projectId ?? guess,
    }));
    if (p.reply && e.replyTo) rows.push({ kind: "reply", title: `Reply to ${e.m.from}`, detail: p.reply });
    try {
      await prisma.emailScanItem.create({
        data: {
          userId,
          workspaceId: scope.workspaceId,
          provider: snap.provider,
          messageId: e.m.id,
          threadId: e.threadId,
          subject: e.m.subject.slice(0, 500),
          fromName: e.m.from.slice(0, 200),
          fromEmail: sender || null,
          snippet: (p.note || e.m.snippet).slice(0, 1_000),
          receivedAt: new Date(e.m.timestamp),
          replyTo: e.replyTo,
          replySubject: replySubject(e.m.subject),
          inReplyTo: e.inReplyTo,
          proposals: { create: rows },
        },
      });
      proposed += rows.length;
      urgent += p.tasks.filter((t) => t.priority === "URGENT" || t.priority === "HIGH").length;
    } catch (err) {
      if (!isUnique(err)) throw err;
    }
  }
  await saveState(userId, now, newest);
  if (proposed > 0) {
    await notify(
      userId,
      scope.workspaceId,
      "review",
      urgent ? `${urgent} urgent item${urgent === 1 ? "" : "s"} from your email` : `${proposed} suggestion${proposed === 1 ? "" : "s"} from your email`,
      `${proposed} suggestion${proposed === 1 ? "" : "s"} from new email ${proposed === 1 ? "waits" : "wait"} in Review${urgent ? `, ${urgent} marked urgent` : ""}.`,
      "/review",
      `review:${now.toISOString().slice(0, 13)}`
    );
  }
  return { status: "ok", proposed };
}

export async function scanForUser(userId: string, now = new Date(), deps: ScanDeps = liveDeps): Promise<ScanResult | null> {
  try {
    const ws = await getActiveWorkspace(userId);
    if (ws.mode === "STUDENT" || (await isDemoWorkspace(ws.workspaceId))) {
      await saveState(userId, now, null);
      return null;
    }
    return await scanMailbox({ userId, workspaceId: ws.workspaceId, teamId: ws.teamId, role: ws.role }, now, deps);
  } catch (err) {
    console.error("[email-review] scan failed for a user:", err instanceof Error ? err.message : err);
    await saveState(userId, now, null).catch(() => {});
    return null;
  }
}

export async function scanDueUsers(now: Date, startUntil: number): Promise<{ due: number; scanned: number }> {
  const due = await prisma.emailScanState.findMany({
    where: { scannedAt: { lt: new Date(now.getTime() - RESCAN_AFTER_MS) } },
    orderBy: { scannedAt: "asc" },
    take: CRON_USERS,
    select: { userId: true },
  });
  let scanned = 0;
  for (let i = 0; i < due.length && Date.now() < startUntil; i += CRON_PARALLEL) {
    const r = await Promise.all(due.slice(i, i + CRON_PARALLEL).map((d) => scanForUser(d.userId, now)));
    scanned += r.filter(Boolean).length;
  }
  return { due: due.length, scanned };
}

const mineWhere = (scope: Scope) => ({ item: { userId: scope.userId, workspaceId: scope.workspaceId } });

export function countPending(scope: Scope): Promise<number> {
  return prisma.emailProposal.count({ where: { status: "pending", ...mineWhere(scope) } });
}

export async function listPending(scope: Scope) {
  const items = await prisma.emailScanItem.findMany({
    where: { userId: scope.userId, workspaceId: scope.workspaceId, proposals: { some: { status: "pending" } } },
    orderBy: { receivedAt: "desc" },
    take: 50,
    select: {
      id: true,
      messageId: true,
      subject: true,
      fromName: true,
      fromEmail: true,
      snippet: true,
      receivedAt: true,
      proposals: {
        where: { status: "pending" },
        orderBy: { createdAt: "asc" },
        select: { id: true, kind: true, title: true, detail: true, dueDate: true, priority: true, projectId: true },
      },
    },
  });
  return items;
}

export async function getReplyDraft(scope: Scope, id: string) {
  const p = await prisma.emailProposal.findFirst({
    where: { id, kind: "reply", ...mineWhere(scope) },
    select: { detail: true, item: { select: { messageId: true, threadId: true, replyTo: true, replySubject: true, inReplyTo: true } } },
  });
  if (!p) return null;
  return {
    messageId: p.item.messageId,
    draft: p.detail,
    reply: { to: p.item.replyTo, subject: p.item.replySubject ?? "", threadId: p.item.threadId, inReplyTo: p.item.inReplyTo },
  };
}

export interface Edits {
  title?: string;
  dueDate?: Date | null;
  priority?: TaskPriority;
  projectId?: string | null;
}

export function parseEdits(body: unknown): Edits | { error: string } {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const out: Edits = {};
  if (b.title !== undefined) {
    const t = typeof b.title === "string" ? b.title.trim() : "";
    if (!t || t.length > MAX_TASK_TITLE) return { error: "invalid_title" };
    out.title = t;
  }
  if (b.dueDate !== undefined) {
    const d = parseDueDate(b.dueDate);
    if (d && "error" in d) return { error: "invalid_due_date" };
    out.dueDate = d;
  }
  if (b.priority !== undefined) {
    if (!PRIORITIES.includes(b.priority as TaskPriority)) return { error: "invalid_priority" };
    out.priority = b.priority as TaskPriority;
  }
  if (b.projectId !== undefined) {
    if (b.projectId !== null && (typeof b.projectId !== "string" || b.projectId.length > 100)) return { error: "invalid_project" };
    out.projectId = (b.projectId as string | null) || null;
  }
  return out;
}

type Tx = Prisma.TransactionClient;

export async function projectFor(tx: Tx, scope: Scope, wanted: string | null): Promise<string> {
  if (wanted) {
    const p = await tx.project.findFirst({ where: { id: wanted, ...scopeFilter(scope), status: "ACTIVE" }, select: { id: true } });
    if (p) return p.id;
  }
  const inbox = await tx.project.findFirst({
    where: { ownerId: scope.userId, workspaceId: scope.workspaceId, title: INBOX_PROJECT_TITLE, status: "ACTIVE" },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (inbox) return inbox.id;
  const created = await tx.project.create({
    data: {
      title: INBOX_PROJECT_TITLE,
      description: "Tasks Vyris created from your email.",
      ownerId: scope.userId,
      workspaceId: scope.workspaceId,
      status: "ACTIVE",
    },
    select: { id: true },
  });
  return created.id;
}

export type Decision =
  | { ok: true; taskId?: string; url?: string; already?: boolean }
  | { ok: false; error: "not_found" };

export async function decideProposal(scope: Scope, id: string, action: "approve" | "dismiss", edits: Edits = {}): Promise<Decision> {
  const result = await prisma.$transaction(async (tx) => {
    const p = await tx.emailProposal.findFirst({
      where: { id, ...mineWhere(scope) },
      select: { id: true, kind: true, status: true, title: true, detail: true, dueDate: true, priority: true, projectId: true, taskId: true, item: { select: { messageId: true } } },
    });
    if (!p) return { ok: false as const, error: "not_found" as const };
    const url = p.kind === "reply" ? reviewLink(p.item.messageId, p.id) : undefined;
    if (p.status !== "pending") return { ok: true as const, already: true, taskId: p.taskId ?? undefined, url };
    const status = action === "approve" ? "approved" : "dismissed";
    const claimed = await tx.emailProposal.updateMany({ where: { id, status: "pending" }, data: { status } });
    if (claimed.count === 0) return { ok: true as const, already: true, url };
    if (action === "dismiss" || p.kind !== "task") return { ok: true as const, url };
    const title = edits.title ?? p.title;
    const dueDate = edits.dueDate !== undefined ? edits.dueDate : p.dueDate;
    const priority = edits.priority ?? p.priority ?? "MEDIUM";
    const projectId = await projectFor(tx, scope, edits.projectId !== undefined ? edits.projectId : p.projectId);
    const task = await tx.task.create({ data: { title, dueDate, priority, projectId, ownerId: scope.userId }, select: { id: true } });
    await tx.emailProposal.update({ where: { id }, data: { taskId: task.id, title, dueDate, priority, projectId } });
    return { ok: true as const, taskId: task.id, created: { projectId, title } };
  });
  if ("created" in result && result.created && result.taskId) {
    await logActivity(scope, { verb: "created", targetKind: "TASK", targetId: result.taskId, projectId: result.created.projectId, summary: result.created.title });
    await syncTasksToCalendar([result.taskId]);
    return { ok: true, taskId: result.taskId };
  }
  return result;
}
