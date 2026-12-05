// lib/task-view.ts
//
// Pure helpers for the Tasks page (board / list / calendar).

export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export const PRIORITY_RANK: Record<Priority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 };

/** "YYYY-MM-DD" of a stored due date. Due dates are saved as UTC midnight, so read the UTC day. */
export function dueKey(dueDate: string | null): string | null {
  return dueDate ? dueDate.slice(0, 10) : null;
}

/**
 * Cells of a month grid, weeks starting Monday: "YYYY-MM-DD" for each day of
 * the month, null for the padding before day 1 and after the last day.
 * `month` is 0-based like Date.
 */
export function monthGrid(year: number, month: number): (string | null)[] {
  const first = new Date(Date.UTC(year, month, 1));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= days; d++) cells.push(new Date(Date.UTC(year, month, d)).toISOString().slice(0, 10));
  while (cells.length % 7) cells.push(null);
  return cells;
}

type Sortable = { dueDate: string | null; priority: Priority; project: { title: string } };
export type SortKey = "due" | "priority" | "project";

/** Sort for the list view: undated tasks last; ties broken by priority (highest first). */
export function compareTasks(key: SortKey, a: Sortable, b: Sortable): number {
  const due = (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  const pri = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
  if (key === "priority") return pri || due;
  if (key === "project") return a.project.title.localeCompare(b.project.title) || due || pri;
  return due || pri;
}
