import { dayIn } from "@/lib/commitments";
import type { BriefMeeting } from "@/lib/morning-brief";
import type { Unanswered } from "@/lib/unanswered";

export const RULE_BOTS = ["promise", "inbox", "weekly", "meeting", "planner"] as const;
export type RuleBotId = (typeof RULE_BOTS)[number];

export function isRuleBot(template: string | null | undefined): template is RuleBotId {
  return !!template && (RULE_BOTS as readonly string[]).includes(template);
}

export const DEFAULT_SCHEDULES: Record<RuleBotId, { kind: "DAILY" | "WEEKLY"; hour: number; day: number | null }> = {
  meeting: { kind: "DAILY", hour: 7, day: null },
  promise: { kind: "DAILY", hour: 8, day: null },
  inbox: { kind: "DAILY", hour: 9, day: null },
  weekly: { kind: "WEEKLY", hour: 16, day: 4 },
  planner: { kind: "WEEKLY", hour: 9, day: 0 },
};

export type RuleProposal = { tool: "plan_project_tasks"; input: Record<string, unknown> };
export type RuleResult = { reply: string; empty: boolean; proposals: RuleProposal[] };

const MAX_ITEMS = 8;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function prettyDay(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${DAYS[dt.getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function section(title: string, lines: string[]): string[] {
  if (!lines.length) return [];
  const shown = lines.slice(0, MAX_ITEMS);
  if (lines.length > shown.length) shown.push(`- and ${lines.length - shown.length} more`);
  return [`**${title}**`, ...shown, ""];
}

function finish(parts: string[], emptyText: string, proposals: RuleProposal[] = []): RuleResult {
  const text = parts.join("\n").trim();
  if (!text && !proposals.length) return { reply: emptyText, empty: true, proposals };
  return { reply: text || emptyText, empty: false, proposals };
}

export type PromiseRow = { text: string; counterpart: string | null; direction: string; dueDate: Date | null };

export function promiseReport(rows: PromiseRow[], now: Date, timeZone: string): RuleResult {
  const today = dayIn(now, timeZone);
  const weekEnd = addDays(today, 7);
  const dated = rows
    .filter((r) => r.dueDate)
    .map((r) => ({ ...r, day: (r.dueDate as Date).toISOString().slice(0, 10) }))
    .sort((a, b) => a.day.localeCompare(b.day));
  const who = (r: PromiseRow) => r.counterpart?.trim() || "someone";
  const lateMine = dated.filter((r) => r.day < today && r.direction === "MINE");
  const lateTheirs = dated.filter((r) => r.day < today && r.direction !== "MINE");
  const dueToday = dated.filter((r) => r.day === today);
  const thisWeek = dated.filter((r) => r.day > today && r.day <= weekEnd);
  const line = (r: PromiseRow & { day: string }) =>
    r.direction === "MINE" ? `- ${r.text} (to ${who(r)}, due ${prettyDay(r.day)})` : `- ${who(r)}: ${r.text} (due ${prettyDay(r.day)})`;
  return finish(
    [
      ...section("Late: you promised", lateMine.map(line)),
      ...section(
        "Late: waiting on them",
        lateTheirs.map((r) => `${line(r)}\n  Follow-up: "Hi ${who(r)}, just checking on ${r.text}. Could you send an update today?"`)
      ),
      ...section("Due today", dueToday.map(line)),
      ...section("Due in the next 7 days", thisWeek.map(line)),
    ],
    "No promises are late or due in the next 7 days."
  );
}

export type InboxCheck = { status: "ok" | "not_connected" | "failed" | "not_checked"; list: Unanswered[] | null };

export function inboxReport(check: InboxCheck): RuleResult {
  if (check.status === "not_connected") return { reply: "Connect Gmail or Outlook so Inbox Bot can find emails waiting on you.", empty: true, proposals: [] };
  if (check.status !== "ok" || !check.list) return { reply: "Inbox Bot couldn't check your inbox this time. It will try again on its next run.", empty: true, proposals: [] };
  const list = [...check.list].sort((a, b) => b.daysWaiting - a.daysWaiting);
  return finish(
    section(
      `${list.length} email${list.length === 1 ? "" : "s"} waiting on your reply`,
      list.map((u) => `- ${u.from}: ${u.subject || "(no subject)"} (${u.daysWaiting} day${u.daysWaiting === 1 ? "" : "s"})`)
    ),
    "No emails are waiting on your reply."
  );
}

export type WeeklyProject = {
  title: string;
  done: string[];
  inProgress: string[];
  blocked: string[];
  overdue: { title: string; day: string }[];
  dueNext: { title: string; day: string }[];
};

export function weeklyReport(projects: WeeklyProject[]): RuleResult {
  const blocks: string[] = [];
  for (const p of projects) {
    const rows = [
      ...(p.done.length ? [`- Done this week: ${p.done.slice(0, 5).join("; ")}${p.done.length > 5 ? ` (+${p.done.length - 5})` : ""}`] : []),
      ...(p.inProgress.length ? [`- In progress: ${p.inProgress.slice(0, 5).join("; ")}`] : []),
      ...(p.blocked.length ? [`- Blocked: ${p.blocked.slice(0, 5).join("; ")}`] : []),
      ...(p.overdue.length ? [`- Late: ${p.overdue.slice(0, 5).map((t) => `${t.title} (${prettyDay(t.day)})`).join("; ")}`] : []),
      ...(p.dueNext.length ? [`- Due next week: ${p.dueNext.slice(0, 5).map((t) => `${t.title} (${prettyDay(t.day)})`).join("; ")}`] : []),
    ];
    if (rows.length) blocks.push(`**${p.title}**`, ...rows, "");
  }
  return finish(blocks, "No project activity this week.");
}

export type MeetingContext = {
  meetings: BriefMeeting[] | null;
  openTasks: Record<string, string[]>;
  promises: PromiseRow[];
};

function localTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone }).format(d);
}

function mentions(p: PromiseRow, m: BriefMeeting): boolean {
  const cp = p.counterpart?.trim().toLowerCase();
  if (!cp || cp.length < 3) return false;
  if (m.title.toLowerCase().includes(cp)) return true;
  return m.attendees.some((a) => {
    const [local, domain = ""] = a.split("@");
    return local.includes(cp.split(/\s+/)[0]) || cp.includes(domain.split(".")[0]);
  });
}

export function meetingReport(ctx: MeetingContext, timeZone: string): RuleResult {
  if (!ctx.meetings) return { reply: "Connect Google Calendar so Meeting Prep Bot can prepare your meetings.", empty: true, proposals: [] };
  const blocks: string[] = [];
  for (const m of ctx.meetings.slice(0, MAX_ITEMS)) {
    const when = m.allDay ? "All day" : localTime(m.start, timeZone);
    const lines = [`**${when} ${m.title}**`];
    if (m.attendees.length) lines.push(`- With: ${m.attendees.slice(0, 4).join(", ")}${m.attendees.length > 4 ? ` (+${m.attendees.length - 4})` : ""}`);
    const tasks = m.project ? ctx.openTasks[m.project] ?? [] : [];
    if (m.project) lines.push(`- Project: ${m.project}${tasks.length ? `, open: ${tasks.slice(0, 3).join("; ")}` : ""}`);
    const related = ctx.promises.filter((p) => mentions(p, m));
    for (const p of related.slice(0, 3)) {
      lines.push(p.direction === "MINE" ? `- You promised: ${p.text}` : `- They promised: ${p.text}`);
    }
    const asks = [
      ...related.filter((p) => p.direction !== "MINE").map((p) => `Where are we on ${p.text}?`),
      ...(tasks.length ? [`Anything blocking ${tasks[0]}?`] : []),
      "What is the next decision you need from them?",
    ].slice(0, 3);
    lines.push(`- Ask: ${asks.join(" / ")}`, "");
    blocks.push(...lines);
  }
  return finish(blocks, "No meetings today.");
}

export type PlannerProject = { id: string; title: string; totalTasks: number; undatedOpen: number; createdAt: Date };

export const STARTER_PLAN: [string, number][] = [
  ["Kickoff call with the client", 1],
  ["Collect brief and assets", 3],
  ["First draft", 7],
  ["Client review", 10],
  ["Final delivery", 14],
];

export function plannerReport(projects: PlannerProject[], now: Date, timeZone: string): RuleResult {
  const today = dayIn(now, timeZone);
  const fresh = projects.filter((p) => p.totalTasks === 0 && now.getTime() - p.createdAt.getTime() <= 14 * 86_400_000).slice(0, 3);
  const undated = projects.filter((p) => p.undatedOpen >= 3);
  const proposals: RuleProposal[] = fresh.map((p) => ({
    tool: "plan_project_tasks",
    input: { projectId: p.id, tasks: STARTER_PLAN.map(([title, days]) => ({ title, dueDateISO: addDays(today, days) })) },
  }));
  return finish(
    [
      ...section("New projects with no tasks (starter plan proposed)", fresh.map((p) => `- ${p.title}`)),
      ...section("Open tasks without a due date", undated.map((p) => `- ${p.title}: ${p.undatedOpen} tasks`)),
    ],
    "Every active project has a plan.",
    proposals
  );
}
