// src/lib/ai/actions.ts
//
// AI actions need the user's approval. When the assistant calls a tool that
// creates or changes data, nothing runs: the call becomes a proposal shown in
// the chat with Approve / Dismiss. Approving runs the same tool, as the user,
// through POST /api/ai/actions, so every scope check in runTool still applies.

import { prisma } from "@/lib/prisma";
import { ownedFilter, scopeFilter, type Scope } from "./scope";
import { workspaceMembersWhere } from "@/lib/workspace";
import { taskAccessWhere } from "@/lib/task-access";
import { docAccessWhere } from "@/lib/docs";
import { MAX_AI_STICKIES, STICKY_COLORS } from "@/lib/board-templates";

const STICKY_COLOR_NAMES = Object.keys(STICKY_COLORS);
import type { VyrisToolName } from "./tools";

export const WRITE_TOOLS = new Set<string>([
  "remember",
  "create_project",
  "create_task",
  "update_task_status",
  "assign_task",
  "plan_project_tasks",
  "create_contact",
  "create_risk",
  "update_risk_status",
  "add_decision_options",
  "set_decision_recommendation",
  "create_decision",
  "create_objective",
  "track_commitment",
  "complete_commitment",
  "add_comment",
  "create_doc",
  "add_board_stickies",
]);

export function isWriteTool(name: string): name is VyrisToolName {
  return WRITE_TOOLS.has(name);
}

/** Longest text any proposed field may carry; longer proposals are refused, so nothing is hidden from the user. */
export const MAX_FIELD_CHARS = 1000;
/** Fields that carry a whole text (a comment, a doc body); still shown in full before approval. */
const LONG_FIELDS: Record<string, Record<string, number>> = {
  add_comment: { body: 4000 },
  create_doc: { body: 8000 },
};

const ENUMS: Record<string, Record<string, readonly string[]>> = {
  update_task_status: { status: ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"] },
  create_task: {},
  create_risk: { severity: ["LOW", "MEDIUM", "HIGH", "CRITICAL"] },
  update_risk_status: { status: ["OPEN", "MITIGATING", "RESOLVED"] },
  track_commitment: { direction: ["MINE", "THEIRS"] },
  complete_commitment: { status: ["DONE", "DROPPED"] },
  add_comment: { targetKind: ["TASK", "PROJECT", "DOC"] },
};

function tooLong(v: unknown): boolean {
  if (typeof v === "string") return v.length > MAX_FIELD_CHARS;
  if (Array.isArray(v)) return v.length > 30 || v.some(tooLong);
  if (v && typeof v === "object") return Object.values(v as Record<string, unknown>).some(tooLong);
  return false;
}

/**
 * One shared step before a proposal is shown AND before it runs: enum values
 * are trimmed and upper-cased and must be valid (no silent fallback to a
 * default), and no text field may exceed MAX_FIELD_CHARS. What the user
 * approves is exactly what runs.
 */
export function normalizeActionInput(
  tool: string,
  input: Record<string, unknown>
): { ok: true; input: Record<string, unknown> } | { ok: false; error: string } {
  const long = LONG_FIELDS[tool] ?? {};
  for (const [field, max] of Object.entries(long)) {
    const v = input[field];
    if (v !== undefined && v !== null && typeof v !== "string") return { ok: false, error: `${field} must be text.` };
    if (typeof v === "string" && v.length > max) return { ok: false, error: `${field} is longer than ${max} characters. Shorten it.` };
  }
  const rest = Object.fromEntries(Object.entries(input).filter(([k]) => !(k in long)));
  if (tooLong(rest)) return { ok: false, error: `A field is longer than ${MAX_FIELD_CHARS} characters. Shorten it.` };
  const out: Record<string, unknown> = { ...input };
  for (const [field, allowed] of Object.entries(ENUMS[tool] ?? {})) {
    if (out[field] === undefined || out[field] === null || out[field] === "") continue;
    const v = typeof out[field] === "string" ? (out[field] as string).trim().toUpperCase() : "";
    if (!allowed.includes(v)) return { ok: false, error: `${field} must be one of ${allowed.join(", ")}.` };
    out[field] = v;
  }
  if (tool === "add_board_stickies") {
    const list = out.stickies;
    if (!Array.isArray(list) || list.length === 0) return { ok: false, error: "Give at least one sticky." };
    if (list.length > MAX_AI_STICKIES) return { ok: false, error: `At most ${MAX_AI_STICKIES} stickies at once.` };
    const clean: { text: string; color?: string }[] = [];
    for (const item of list) {
      const text = typeof (item as { text?: unknown })?.text === "string" ? ((item as { text: string }).text).trim() : "";
      const color = (item as { color?: unknown })?.color;
      if (!text || text.length > 200) return { ok: false, error: "Each sticky needs text of at most 200 characters." };
      if (color !== undefined && color !== null && !(typeof color === "string" && STICKY_COLOR_NAMES.includes(color))) {
        return { ok: false, error: `Sticky colour must be one of ${STICKY_COLOR_NAMES.join(", ")}.` };
      }
      clean.push(typeof color === "string" ? { text, color } : { text });
    }
    out.stickies = clean;
  }
  return { ok: true, input: out };
}

/**
 * Every field the action will save, as "Label: value" lines, so nothing is
 * hidden behind the one-line summary. Values are shown in full (they are
 * capped at MAX_FIELD_CHARS by normalizeActionInput).
 */
export function actionDetails(input: Record<string, unknown>): string[] {
  // "dueDateISO" -> "Due date", "projectId" -> "Project id"
  const label = (k: string) => {
    const words = k.replace(/ISO$/, "").replace(/([A-Z])/g, " $1").trim().toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  };
  const show = (v: unknown): string =>
    typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v);
  const lines: string[] = [];
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null || v === "") continue;
    // Record ids are internal; the summary already names the record (looked
    // up in the caller's scope), and an id carries nothing that gets saved.
    if (/Id$/.test(k)) continue;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item && typeof item === "object") {
          const parts = Object.entries(item as Record<string, unknown>)
            .filter(([, x]) => x !== undefined && x !== null && x !== "")
            .map(([ik, x]) => `${label(ik)}: ${show(x)}`);
          lines.push(`${label(k)} ${i + 1}: ${parts.join("; ")}`);
        } else lines.push(`${label(k)} ${i + 1}: ${show(item)}`);
      });
    } else lines.push(`${label(k)}: ${show(v)}`);
  }
  return lines;
}

export interface PendingAction {
  /** The model's tool-call id; unique within one reply. */
  id: string;
  tool: VyrisToolName;
  input: Record<string, unknown>;
  /** One line the user reads before approving, e.g. Create project "Q3 launch". */
  summary: string;
  /** Every field that will be saved, shown under the summary. */
  details: string[];
}

/** What the model is told instead of a tool result: nothing happened yet. */
export const AWAITING_APPROVAL = {
  ok: true,
  status: "awaiting_user_approval",
  note:
    "Nothing was changed. This action is shown to the user with Approve and Dismiss buttons. Tell them briefly what you proposed and that it happens only when they approve. Do not claim it is done.",
};

const str = (v: unknown, max = 120): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** Quote a value safely: embedded quotes can't make it read as two values. */
const q = (v: string) => JSON.stringify(v);

const STATUS_LABEL: Record<string, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  BLOCKED: "Blocked",
  DONE: "Done",
  OPEN: "Open",
  MITIGATING: "Mitigating",
  RESOLVED: "Resolved",
  DROPPED: "Dropped",
};

/**
 * Pure part of the summary: built from the tool input and names already looked
 * up. Kept separate so it can be tested without a database.
 */
export function summarizeAction(
  tool: string,
  input: Record<string, unknown>,
  names: { task?: string; project?: string; risk?: string; decision?: string; person?: string; commitment?: string; doc?: string } = {}
): string {
  const task = names.task ? q(names.task) : "a task";
  const project = names.project ?? str(input.projectTitle);
  const inProject = project ? ` in ${q(project)}` : "";
  switch (tool) {
    case "remember":
      return `Remember a note: ${q(str(input.content, MAX_FIELD_CHARS))}`;
    case "create_project":
      return `Create project ${q(str(input.title))}`;
    case "create_task": {
      const due = str(input.dueDateISO, 10);
      return `Create task ${q(str(input.title))}${inProject}${due ? `, due ${due}` : ""}`;
    }
    case "update_task_status":
      return `Mark ${task} as ${STATUS_LABEL[str(input.status)] ?? str(input.status)}`;
    case "assign_task":
      return `Assign ${task} to ${names.person ?? "a teammate"}`;
    case "plan_project_tasks": {
      const tasks = Array.isArray(input.tasks) ? input.tasks : [];
      const titles = tasks
        .map((t) => str((t as Record<string, unknown> | null)?.title, 60))
        .filter(Boolean);
      const shown = titles.slice(0, 5).map(q).join(", ");
      const more = titles.length > 5 ? ` and ${titles.length - 5} more` : "";
      return `Add ${titles.length} task${titles.length === 1 ? "" : "s"}${inProject}: ${shown}${more}`;
    }
    case "create_contact":
      return `Add contact ${q(str(input.name))}${str(input.company) ? ` (${str(input.company)})` : ""}`;
    case "create_risk":
      return `Log risk ${q(str(input.title))}`;
    case "update_risk_status":
      return `Set risk ${names.risk ? q(names.risk) : ""} to ${STATUS_LABEL[str(input.status)] ?? str(input.status)}`.replace("  ", " ");
    case "add_decision_options": {
      const n = Array.isArray(input.options) ? input.options.length : 0;
      return `Add ${n} option${n === 1 ? "" : "s"} to decision ${names.decision ? q(names.decision) : ""}`.trim();
    }
    case "set_decision_recommendation":
      return `Save a recommendation on decision ${names.decision ? q(names.decision) : ""}`.trim();
    case "create_decision":
      return `Create decision ${q(str(input.title))}${str(input.deadline, 20) ? `, decide by ${str(input.deadline, 20)}` : ""}`;
    case "create_objective":
      return `Create goal ${q(str(input.title))} for ${str(input.quarter, 20) || "this quarter"}`;
    case "track_commitment": {
      const who = str(input.counterpart);
      const due = str(input.dueDate, 10);
      const mine = str(input.direction).toUpperCase() !== "THEIRS";
      return `${mine ? "Track your promise" : `Track ${who ? `${who}'s` : "their"} promise`}: ${q(str(input.text, 300))}${
        mine && who ? ` to ${who}` : ""
      }${due ? `, due ${due}` : ""}`;
    }
    case "complete_commitment":
      return `Mark promise ${names.commitment ? q(names.commitment) : ""} as ${STATUS_LABEL[str(input.status)] ?? str(input.status)}`.replace("  ", " ");
    case "add_comment": {
      const kind = str(input.targetKind).toUpperCase();
      const on = kind === "TASK" ? (names.task ? `task ${q(names.task)}` : "a task")
        : kind === "DOC" ? (names.doc ? `doc ${q(names.doc)}` : "a doc")
        : names.project ? `project ${q(names.project)}` : "a project";
      return `Comment on ${on}`;
    }
    case "add_board_stickies": {
      const n = Array.isArray(input.stickies) ? input.stickies.length : 0;
      return `Add ${n} stick${n === 1 ? "y" : "ies"} to board ${names.doc ? q(names.doc) : ""} in a frame ${q(str(input.title, 60))}`.replace("  ", " ");
    }
    case "create_doc":
      return `Create doc ${q(str(input.title))}${project ? `, shared with ${q(project)}` : ", private"}`;
    default:
      return `Run ${tool}`;
  }
}

/** Summary with record names looked up inside the caller's scope (never outside it). */
export async function describeAction(tool: string, input: Record<string, unknown>, scope: Scope): Promise<string> {
  const where = scopeFilter(scope);
  const names: Parameters<typeof summarizeAction>[2] = {};
  try {
    const taskId = str(input.taskId, 100);
    if (taskId) {
      const t = await prisma.task.findFirst({ where: { id: taskId, ...taskAccessWhere(scope) }, select: { title: true } });
      if (t) names.task = t.title;
    }
    const projectId = str(input.projectId, 100);
    if (projectId) {
      const p = await prisma.project.findFirst({ where: { id: projectId, ...where }, select: { title: true } });
      if (p) names.project = p.title;
    }
    // add_comment names its target by kind + id.
    const targetId = str(input.targetId, 100);
    const targetKind = str(input.targetKind).toUpperCase();
    if (targetId && targetKind === "TASK") {
      const t = await prisma.task.findFirst({ where: { id: targetId, ...taskAccessWhere(scope) }, select: { title: true } });
      if (t) names.task = t.title;
    } else if (targetId && targetKind === "PROJECT") {
      const p = await prisma.project.findFirst({ where: { id: targetId, ...where }, select: { title: true } });
      if (p) names.project = p.title;
    } else if (targetId && targetKind === "DOC") {
      const d = await prisma.doc.findFirst({ where: { id: targetId, ...docAccessWhere(scope) }, select: { title: true } });
      if (d) names.doc = d.title;
    }
    const docId = str(input.docId, 100);
    if (docId) {
      const d = await prisma.doc.findFirst({ where: { id: docId, kind: "BOARD", ...docAccessWhere(scope) }, select: { title: true } });
      if (d) names.doc = d.title;
    }
    const riskId = str(input.riskId, 100);
    if (riskId) {
      const r = await prisma.risk.findFirst({ where: { id: riskId, ...where }, select: { title: true } });
      if (r) names.risk = r.title;
    }
    const decisionId = str(input.decisionId, 100);
    if (decisionId) {
      const d = await prisma.decision.findFirst({ where: { id: decisionId, ...where }, select: { title: true } });
      if (d) names.decision = d.title;
    }
    const commitmentId = str(input.commitmentId, 100);
    if (commitmentId) {
      const c = await prisma.commitment.findFirst({ where: { id: commitmentId, ...ownedFilter(scope) }, select: { text: true } });
      if (c) names.commitment = c.text;
    }
    const assigneeId = str(input.assigneeId, 100);
    if (assigneeId) {
      const u = await prisma.user.findFirst({
        where: { id: assigneeId, ...(scope.teamId ? workspaceMembersWhere(scope.workspaceId) : { id: scope.userId }) },
        select: { name: true, email: true },
      });
      if (u) names.person = u.name ?? u.email ?? undefined;
    }
  } catch {
    // Names are a nicety; the summary still works without them.
  }
  return summarizeAction(tool, input, names);
}
