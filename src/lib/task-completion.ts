export function completedAtChange(previous: string, next: string, now: Date = new Date()): Date | null | undefined {
  if (next === "DONE" && previous !== "DONE") return now;
  if (next !== "DONE" && previous === "DONE") return null;
  return undefined;
}
