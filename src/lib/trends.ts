export interface TrendMetrics {
  openTasks: number;
  overdue: number;
  blocked: number;
  doneLast7: number;
  createdLast7: number;
}

export type TrendKey = keyof TrendMetrics;

export interface UnusualChange {
  metric: TrendKey;
  label: string;
  today: number;
  usual: number;
  direction: "worse" | "better";
}

export const MIN_HISTORY_DAYS = 3;
export const HISTORY_DAYS = 7;

const RULES: { metric: TrendKey; worseWhen: "up" | "down"; minJump: number; noun: string }[] = [
  { metric: "overdue", worseWhen: "up", minJump: 3, noun: "overdue tasks" },
  { metric: "blocked", worseWhen: "up", minJump: 2, noun: "blocked tasks" },
  { metric: "openTasks", worseWhen: "up", minJump: 5, noun: "open tasks" },
  { metric: "createdLast7", worseWhen: "up", minJump: 5, noun: "new tasks this week" },
  { metric: "doneLast7", worseWhen: "down", minJump: 3, noun: "tasks finished this week" },
];

export function detectUnusualChanges(history: TrendMetrics[], today: TrendMetrics): UnusualChange[] {
  const recent = history.slice(-HISTORY_DAYS);
  if (recent.length < MIN_HISTORY_DAYS) return [];
  const out: UnusualChange[] = [];
  for (const rule of RULES) {
    const usual = recent.reduce((sum, h) => sum + h[rule.metric], 0) / recent.length;
    const now = today[rule.metric];
    const delta = now - usual;
    const big = Math.abs(delta) >= rule.minJump && Math.abs(delta) >= usual * 0.5;
    if (!big) continue;
    const up = delta > 0;
    const worse = rule.worseWhen === "up" ? up : !up;
    if (rule.worseWhen === "down" && !worse) continue;
    const rounded = Math.round(usual * 10) / 10;
    out.push({
      metric: rule.metric,
      today: now,
      usual: rounded,
      direction: worse ? "worse" : "better",
      label: `${now} ${rule.noun}, ${up ? "up" : "down"} from about ${rounded} on a usual day`,
    });
  }
  return out.sort((a, b) => {
    if (a.direction !== b.direction) return a.direction === "worse" ? -1 : 1;
    const rel = (c: UnusualChange) => Math.abs(c.today - c.usual) / Math.max(c.usual, 1);
    return rel(b) - rel(a);
  });
}

export function snapshotDay(at: Date, timeZone: string = "UTC"): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}
