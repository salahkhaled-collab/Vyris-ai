// src/lib/contributions.ts
//
// "Who did what" for a project (ADR 0002 phase 6): counts of real actions from
// the activity log, plus each person's open responsibilities (tasks assigned to
// them). Never time spent or keystrokes. Pure, so the API and tests share it.

export type ContribEvent = { actorId: string | null; actorName: string | null; verb: string; targetKind: string };
export type ContribTask = { personId: string; personName: string | null; status: string; dueDate: Date | null };

export interface ContribRow {
  id: string;
  name: string;
  tasksDone: number;
  tasksCreated: number;
  docsCreated: number;
  docEdits: number;
  comments: number;
  files: number;
  openTasks: number;
  overdue: number;
  /** All counted actions (not open tasks), used for sorting. */
  total: number;
}

const blank = (id: string, name: string | null): ContribRow => ({
  id,
  name: name?.trim() || "Someone",
  tasksDone: 0,
  tasksCreated: 0,
  docsCreated: 0,
  docEdits: 0,
  comments: 0,
  files: 0,
  openTasks: 0,
  overdue: 0,
  total: 0,
});

/** Which counter an activity event adds to (null = not counted, e.g. status changes or deletes). */
export function contributionOf(e: Pick<ContribEvent, "verb" | "targetKind">): keyof ContribRow | null {
  if (e.verb === "completed" && e.targetKind === "TASK") return "tasksDone";
  if (e.verb === "created" && e.targetKind === "TASK") return "tasksCreated";
  if (e.verb === "created" && e.targetKind === "DOC") return "docsCreated";
  // Doc edits are logged at most once per author per 10 minutes, so this counts work sessions, not keystrokes.
  if (e.verb === "edited" && e.targetKind === "DOC") return "docEdits";
  if (e.verb === "commented") return "comments";
  if (e.verb === "uploaded" && e.targetKind === "FILE") return "files";
  return null;
}

export function summarizeContributions(events: ContribEvent[], tasks: ContribTask[], now: Date = new Date()): ContribRow[] {
  const rows = new Map<string, ContribRow>();
  const row = (id: string, name: string | null) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = blank(id, name)));
    return r;
  };
  for (const e of events) {
    const key = contributionOf(e);
    if (!key || !e.actorId) continue;
    const r = row(e.actorId, e.actorName);
    (r[key] as number) += 1;
    r.total += 1;
  }
  for (const t of tasks) {
    if (t.status === "DONE") continue;
    const r = row(t.personId, t.personName);
    r.openTasks += 1;
    if (t.dueDate && t.dueDate.getTime() < now.getTime()) r.overdue += 1;
  }
  return [...rows.values()].sort((a, b) => b.total - a.total || b.openTasks - a.openTasks || a.name.localeCompare(b.name));
}

/** "7" | "30" | "all" -> the start date (null = all time). Anything else means 30 days. */
export function contributionSince(range: string | null, now: Date = new Date()): { range: "7" | "30" | "all"; since: Date | null } {
  if (range === "all") return { range: "all", since: null };
  const days = range === "7" ? 7 : 30;
  return { range: days === 7 ? "7" : "30", since: new Date(now.getTime() - days * 86_400_000) };
}
