export type Priority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export const PRIORITY_RANK: Record<Priority, number> = { LOW: 0, MEDIUM: 1, HIGH: 2, URGENT: 3 };

export function dueKey(dueDate: string | null): string | null {
  return dueDate ? dueDate.slice(0, 10) : null;
}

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

export function compareTasks(key: SortKey, a: Sortable, b: Sortable): number {
  const due = (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999");
  const pri = PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority];
  if (key === "priority") return pri || due;
  if (key === "project") return a.project.title.localeCompare(b.project.title) || due || pri;
  return due || pri;
}
