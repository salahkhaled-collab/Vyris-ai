import { ASSIGNMENT_TITLE_MAX, COURSE_CODE_MAX, COURSE_NAME_MAX } from "@/lib/study";

export const MOODLE_PATH = "/calendar/export_execute.php";
export const MOODLE_MAX_EVENTS = 300;
export const MOODLE_PAST_GRACE_MS = 24 * 60 * 60 * 1000;

export interface IcsEvent {
  uid: string;
  summary: string;
  start: Date;
  category: string | null;
}

export interface PlannedAssignment {
  externalId: string;
  title: string;
  dueAt: Date;
  course: { name: string; code: string } | null;
  exists: boolean;
}

const BAD_LINK =
  "That isn't a Moodle calendar link. In Moodle open Calendar, then Import or export calendars, then Export calendar, and copy the calendar URL.";

export function checkMoodleUrl(raw: unknown): { url: string } | { error: string } {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 2000) return { error: BAD_LINK };
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { error: BAD_LINK };
  }
  if (u.protocol !== "https:") return { error: "The Moodle link must start with https://" };
  if (u.username || u.password || (u.port && u.port !== "443")) return { error: BAD_LINK };
  if (isIpLiteral(u.hostname)) return { error: BAD_LINK };
  if (!u.pathname.endsWith(MOODLE_PATH) || !u.searchParams.get("authtoken")) return { error: BAD_LINK };
  u.hash = "";
  return { url: u.toString() };
}

function isIpLiteral(host: string): boolean {
  return host.startsWith("[") || /^[\d.]+$/.test(host);
}

export function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIp(mapped[1]);
  const v4 = lower.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    );
  }
  return lower === "::" || lower === "::1" || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
}

function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

function zoneOffsetMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute"), n("second")) - utcMs;
}

export function parseIcsDate(value: string, params: string): Date | null {
  const day = value.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (day) return new Date(Date.UTC(+day[1], +day[2] - 1, +day[3], 23, 59));
  const m = value.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const tz = params.match(/(?:^|;)TZID=("?)([^";]+)\1/i)?.[2];
  if (m[7] || !tz) return new Date(wall);
  try {
    const guess = wall - zoneOffsetMs(wall, tz);
    return new Date(wall - zoneOffsetMs(guess, tz));
  } catch {
    return new Date(wall);
  }
}

export function parseIcs(text: string): IcsEvent[] {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const out: IcsEvent[] = [];
  let cur: Record<string, { params: string; value: string }> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") {
      cur = {};
      continue;
    }
    if (line === "END:VEVENT") {
      const ev = cur && toEvent(cur);
      if (ev) out.push(ev);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const [name, ...params] = line.slice(0, colon).split(";");
    cur[name.toUpperCase()] ??= { params: params.join(";"), value: line.slice(colon + 1) };
  }
  return out;
}

function toEvent(p: Record<string, { params: string; value: string }>): IcsEvent | null {
  const uid = p.UID?.value.trim();
  const when = p.DTSTART ?? p.DTEND;
  const start = when ? parseIcsDate(when.value.trim(), when.params) : null;
  if (!uid || !start) return null;
  const rawCategory = p.CATEGORIES?.value.split(/(?<!\\),/)[0];
  const category = rawCategory ? unescapeText(rawCategory).trim() || null : null;
  return { uid, summary: unescapeText(p.SUMMARY?.value ?? "").trim(), start, category };
}

export function cleanTitle(summary: string): string {
  return summary.replace(/\s+is due$/i, "").trim().slice(0, ASSIGNMENT_TITLE_MAX) || "Moodle event";
}

export function planSync(events: IcsEvent[], existing: Set<string>, now: Date): PlannedAssignment[] {
  const seen = new Set<string>();
  const out: PlannedAssignment[] = [];
  for (const e of events) {
    if (!e.category || /\bopens$/i.test(e.summary)) continue;
    const externalId = `moodle:${e.uid}`.slice(0, 300);
    if (seen.has(externalId)) continue;
    seen.add(externalId);
    const exists = existing.has(externalId);
    if (!exists && e.start.getTime() < now.getTime() - MOODLE_PAST_GRACE_MS) continue;
    out.push({
      externalId,
      title: cleanTitle(e.summary),
      dueAt: e.start,
      course: { name: e.category.slice(0, COURSE_NAME_MAX), code: e.category.slice(0, COURSE_CODE_MAX) },
      exists,
    });
    if (out.length >= MOODLE_MAX_EVENTS) break;
  }
  return out;
}
