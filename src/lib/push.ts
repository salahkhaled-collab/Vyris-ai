import type { MorningBrief } from "./morning-brief";

const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];

export function isAllowedEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

export function validateSubscription(raw: unknown): { ok: true; value: PushSubscriptionInput } | { ok: false; error: string } {
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Send the browser's subscription." };
  const o = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  const endpoint = typeof o.endpoint === "string" ? o.endpoint.trim() : "";
  if (!endpoint || endpoint.length > 1000 || !isAllowedEndpoint(endpoint)) return { ok: false, error: "This browser's push service isn't supported." };
  const p256dh = typeof o.keys?.p256dh === "string" ? o.keys.p256dh : "";
  const auth = typeof o.keys?.auth === "string" ? o.keys.auth : "";
  if (!B64URL.test(p256dh) || p256dh.length > 200 || !B64URL.test(auth) || auth.length > 100) {
    return { ok: false, error: "The subscription keys are missing." };
  }
  return { ok: true, value: { endpoint, p256dh, auth } };
}

export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const os = /iPhone|iPad/.test(ua) ? "iPhone" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return os ? `${browser} on ${os}` : browser;
}

export const NOTIFY_KINDS = ["mention", "assigned", "review", "due", "bot"] as const;
export type NotifyKind = (typeof NOTIFY_KINDS)[number];
export const PUSH_KINDS: NotifyKind[] = ["mention", "assigned", "review", "bot"];
export const PUSH_KIND_LABELS: Record<string, string> = {
  mention: "Someone mentions you",
  assigned: "A task is assigned to you",
  review: "New emails wait in Review",
  bot: "A bot finishes a run",
};

export const DEFAULT_PUSH_HOUR = 7;

export function parseHour(v: unknown): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 23 ? v : null;
}

export function localHour(now: Date, timeZone: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(now));
  } catch {
    return now.getUTCHours();
  }
}

export function isDue(now: Date, timeZone: string, pushHour: number | null, lastSentAt: Date | null): boolean {
  if (localHour(now, timeZone) !== (pushHour ?? DEFAULT_PUSH_HOUR)) return false;
  return !lastSentAt || now.getTime() - lastSentAt.getTime() >= 20 * 3600_000;
}

export function hourLabel(hour: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:00 ${hour < 12 ? "AM" : "PM"}`;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

const clip = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);

function timeIn(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone });
  } catch {
    return "";
  }
}

export function morningPush(brief: MorningBrief, timeZone: string, study: string | null = null): PushPayload {
  const base = { url: "/dashboard", tag: "vyris-morning" };
  if (brief.allClear && !study) return { ...base, title: "A clear day ahead", body: "Nothing urgent, nothing late. Open Vyris to plan your focus." };

  const meetings = (brief.meetings ?? []).filter((m) => !m.allDay && m.kind !== "reminder");
  const reminders = (brief.meetings ?? []).filter((m) => m.kind === "reminder");
  const parts = brief.focus.map((f) => f.title);
  if (study) parts.unshift(study.replace(/\.$/, ""));
  if (meetings.length > 0) {
    const first = meetings[0];
    const at = timeIn(first.start, timeZone);
    parts.push(meetings.length === 1 ? `Meeting${at ? ` at ${at}` : ""}: ${first.title}` : `${meetings.length} meetings, first${at ? ` at ${at}` : ""}`);
  }
  if (reminders.length > 0) {
    const r = reminders[0];
    const at = r.allDay ? "" : timeIn(r.start, timeZone);
    parts.push(reminders.length === 1 ? `Reminder${at ? ` ${at}` : ""}: ${r.title}` : `${reminders.length} reminders, first: ${r.title}`);
  }
  const waiting = (brief.unanswered ?? []).length;
  if (waiting > 0 && !brief.focus.some((f) => f.kind === "reply")) parts.push(`${waiting} ${waiting === 1 ? "person is" : "people are"} waiting on your reply`);

  const n = brief.focus.length;
  const title =
    n > 0
      ? `Don't forget: ${n} thing${n === 1 ? "" : "s"} today`
      : meetings.length > 0
        ? "Your day in Vyris"
        : study
          ? "Your assignments"
          : "Your Vyris brief";
  const body = parts.length > 0 ? parts.join(" · ") : "Open Vyris to see today.";
  return { ...base, title, body: clip(body, 220) };
}
