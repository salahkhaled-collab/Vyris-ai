// src/lib/study.ts
//
// Student Mode: input checks for courses and assignments, and grouping
// assignments by when they're due (in the user's own time zone).
// Pure and client-safe: the API routes, the Study page and the morning
// notification all use it.

import { zonedDate, zonedMidnight } from "@/lib/calendar";

export const COURSE_NAME_MAX = 120;
export const COURSE_CODE_MAX = 20;
export const ASSIGNMENT_TITLE_MAX = 200;
export const ASSIGNMENT_NOTES_MAX = 2000;

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
}

/** Notes keep their line breaks. */
function notesText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, ASSIGNMENT_NOTES_MAX) : null;
}

function date(value: unknown): Date | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const d = new Date(value);
  // Reject nonsense years so a typo can't land in 20250 or 1970.
  return Number.isNaN(d.getTime()) || d.getUTCFullYear() < 2000 || d.getUTCFullYear() > 2100 ? null : d;
}

type Err = { error: string; message: string };
const err = (error: string, message: string): Err => ({ error, message });

export interface CourseInput {
  name?: string;
  code?: string | null;
}

/** For create (`partial` false: name required) and edit (`partial` true). */
export function parseCourseInput(raw: unknown, partial: boolean): CourseInput | Err {
  if (typeof raw !== "object" || raw === null) return err("invalid_body", "Send a JSON object.");
  const b = raw as Record<string, unknown>;
  const out: CourseInput = {};
  if (b.name !== undefined || !partial) {
    const name = text(b.name, COURSE_NAME_MAX);
    if (!name) return err("invalid_name", "Give the course a name.");
    out.name = name;
  }
  if (b.code !== undefined) out.code = b.code === null ? null : text(b.code, COURSE_CODE_MAX);
  return out;
}

export interface AssignmentInput {
  title?: string;
  dueAt?: Date;
  courseId?: string | null;
  notes?: string | null;
  done?: boolean;
}

/** For create (`partial` false: title and dueAt required) and edit (`partial` true). */
export function parseAssignmentInput(raw: unknown, partial: boolean): AssignmentInput | Err {
  if (typeof raw !== "object" || raw === null) return err("invalid_body", "Send a JSON object.");
  const b = raw as Record<string, unknown>;
  const out: AssignmentInput = {};
  if (b.title !== undefined || !partial) {
    const title = text(b.title, ASSIGNMENT_TITLE_MAX);
    if (!title) return err("invalid_title", "Give the assignment a title.");
    out.title = title;
  }
  if (b.dueAt !== undefined || !partial) {
    const due = date(b.dueAt);
    if (!due) return err("invalid_due", "Pick a valid due date.");
    out.dueAt = due;
  }
  if (b.courseId !== undefined) {
    if (b.courseId !== null && (typeof b.courseId !== "string" || b.courseId.length > 64)) {
      return err("invalid_course", "Unknown course.");
    }
    out.courseId = b.courseId === "" ? null : (b.courseId as string | null);
  }
  if (b.notes !== undefined) out.notes = b.notes === null ? null : notesText(b.notes);
  if (b.done !== undefined) {
    if (typeof b.done !== "boolean") return err("invalid_done", "done must be true or false.");
    out.done = b.done;
  }
  return out;
}

export type DueGroup = "overdue" | "today" | "week" | "later" | "done";

export const DUE_GROUP_LABELS: Record<DueGroup, string> = {
  overdue: "Overdue",
  today: "Due today",
  week: "This week",
  later: "Later",
  done: "Done",
};

/**
 * Which group an assignment belongs in. "today" is the user's calendar day;
 * "week" is the next 7 days after today. Done always wins.
 */
export function dueGroup(a: { dueAt: Date | string; doneAt?: Date | string | null }, now: Date, tz: string): DueGroup {
  if (a.doneAt) return "done";
  const due = new Date(a.dueAt).getTime();
  if (due < now.getTime()) return "overdue";
  const t = zonedDate(now, tz);
  if (due < zonedMidnight(t.y, t.m, t.d + 1, tz).getTime()) return "today";
  if (due < zonedMidnight(t.y, t.m, t.d + 8, tz).getTime()) return "week";
  return "later";
}

/** Assignments bucketed by group, each sorted by due date (done: most recent first). */
export function groupAssignments<T extends { dueAt: Date | string; doneAt?: Date | string | null }>(
  list: T[],
  now: Date,
  tz: string
): Record<DueGroup, T[]> {
  const out: Record<DueGroup, T[]> = { overdue: [], today: [], week: [], later: [], done: [] };
  for (const a of list) out[dueGroup(a, now, tz)].push(a);
  const byDue = (x: T, y: T) => new Date(x.dueAt).getTime() - new Date(y.dueAt).getTime();
  for (const g of ["overdue", "today", "week", "later"] as const) out[g].sort(byDue);
  out.done.sort((x, y) => byDue(y, x));
  return out;
}

/** The morning notification line for a student, or null when nothing is due soon. */
export function studySummary(counts: { overdue: number; today: number; week: number }): string | null {
  const parts: string[] = [];
  if (counts.overdue) parts.push(`${counts.overdue} overdue`);
  if (counts.today) parts.push(`${counts.today} due today`);
  if (counts.week) parts.push(`${counts.week} due this week`);
  return parts.length ? `Assignments: ${parts.join(", ")}.` : null;
}
