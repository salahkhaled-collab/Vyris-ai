// src/lib/bot-schedule.ts
//
// When a scheduled Vyris Bot runs (phase 2). Pure: the Bots page, the API and
// the hourly job share it. Times are in the owner's own time zone.

import { dayIn } from "@/lib/commitments";
import { localHour } from "@/lib/push";

export const SCHEDULE_KINDS = ["DAILY", "WEEKLY"] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];
export const SCHEDULE_TASK_MAX = 500;
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export type Schedule = { kind: ScheduleKind; hour: number; day: number | null; task: string } | null;

/** Validate a schedule from a request; null input = no schedule. */
export function validateSchedule(raw: unknown): { ok: true; value: Schedule } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null };
  const r = (typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (!SCHEDULE_KINDS.includes(r.kind as ScheduleKind)) return { ok: false, error: "Choose daily or weekly." };
  const hour = Number(r.hour);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return { ok: false, error: "Choose an hour between 0 and 23." };
  const day = r.kind === "WEEKLY" ? Number(r.day) : null;
  if (day !== null && (!Number.isInteger(day) || day < 0 || day > 6)) return { ok: false, error: "Choose a day of the week." };
  const task = typeof r.task === "string" ? r.task.trim() : "";
  if (!task) return { ok: false, error: "Say what the bot should do on each run." };
  if (task.length > SCHEDULE_TASK_MAX) return { ok: false, error: `Keep the task under ${SCHEDULE_TASK_MAX} characters.` };
  return { ok: true, value: { kind: r.kind as ScheduleKind, hour, day, task } };
}

/** Day of the week (0 = Sunday) where the owner is. */
export function localWeekday(now: Date, timeZone: string): number {
  const [y, m, d] = dayIn(now, timeZone).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Due on this hourly run: today is a run day, the chosen hour has come (a run
 * missed earlier today still catches up), and it hasn't run yet today.
 */
export function isBotRunDue(s: Schedule, now: Date, timeZone: string, lastRunAt: Date | null): boolean {
  if (!s) return false;
  if (s.kind === "WEEKLY" && localWeekday(now, timeZone) !== s.day) return false;
  if (localHour(now, timeZone) < s.hour) return false;
  return !lastRunAt || dayIn(lastRunAt, timeZone) !== dayIn(now, timeZone);
}

/** "Every Friday at 16:00" / "Every day at 08:00". */
export function describeSchedule(s: Schedule): string {
  if (!s) return "Chat only";
  const at = `${String(s.hour).padStart(2, "0")}:00`;
  return s.kind === "WEEKLY" ? `Every ${DAY_NAMES[s.day ?? 0]} at ${at}` : `Every day at ${at}`;
}

/** Schedule from the database columns. */
export function scheduleOf(b: { scheduleKind: string | null; scheduleHour: number | null; scheduleDay: number | null; scheduleTask: string | null }): Schedule {
  if (!b.scheduleKind || b.scheduleHour === null || !b.scheduleTask) return null;
  return { kind: b.scheduleKind as ScheduleKind, hour: b.scheduleHour, day: b.scheduleDay, task: b.scheduleTask };
}
