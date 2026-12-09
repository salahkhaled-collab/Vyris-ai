export type MyTask = {
  id: string;
  title: string;
  status: "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";
  dueDate: string | null;
  project: { id: string; title: string } | null;
};

export function myOpenTasks(tasks: MyTask[], limit: number): MyTask[] {
  const t = (d: string | null) => (d ? new Date(d).getTime() : Infinity);
  return tasks
    .filter((x) => x.status !== "DONE")
    .sort((a, b) => Number(b.status === "BLOCKED") - Number(a.status === "BLOCKED") || t(a.dueDate) - t(b.dueDate))
    .slice(0, limit);
}

export function dueLabel(due: string | null, now: Date): { text: string; overdue: boolean } | null {
  if (!due) return null;
  const d = new Date(due);
  const day = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate());
  const diff = Math.round((day(d) - day(now)) / 86_400_000);
  if (diff < 0) return { text: diff === -1 ? "1 day late" : `${-diff} days late`, overdue: true };
  if (diff === 0) return { text: "Today", overdue: false };
  if (diff === 1) return { text: "Tomorrow", overdue: false };
  return { text: d.toLocaleDateString("en-GB", { day: "numeric", month: "short" }), overdue: false };
}
