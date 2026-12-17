import { prisma } from "@/lib/prisma";
import { getGoogleAccessToken } from "@/lib/google-token";
import { GraphError, calendarSourceFor, getMicrosoftAccessToken } from "@/lib/microsoft";
import { graphWrite, outlookEventBody } from "@/lib/outlook-write";
import { ownWhere } from "@/lib/study-server";
import type { Scope } from "@/lib/ai/scope";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const MAX_PER_RUN = 25;
const MAX_FAILURES_IN_A_ROW = 3;
const TIME_BUDGET_MS = 40_000;
const DAY = 86_400_000;

export interface StudyEventInput {
  id: string;
  title: string;
  dueAt: Date;
  course: { code: string | null; name: string } | null;
}

export function studyEventId(assignmentId: string): string {
  return "a0" + Buffer.from(assignmentId, "utf8").toString("hex");
}

export function studyEvent(a: StudyEventInput) {
  const label = a.course ? a.course.code || a.course.name : null;
  return {
    summary: `Due: ${a.title}${label ? ` (${label})` : ""}`,
    description: "Added by Vyris from your Study page.",
    start: { dateTime: a.dueAt.toISOString() },
    end: { dateTime: new Date(a.dueAt.getTime() + 15 * 60_000).toISOString() },
    transparency: "transparent",
    status: "confirmed",
    reminders: {
      useDefault: false,
      overrides: [
        { method: "popup", minutes: 1440 },
        { method: "popup", minutes: 60 },
      ],
    },
    extendedProperties: { private: { vyrisKind: "reminder", vyrisAssignment: a.id } },
  };
}

type StudyEvent = ReturnType<typeof studyEvent>;

export function studySig(event: StudyEvent): string {
  return JSON.stringify([event.summary, event.start.dateTime]);
}

type When = { dateTime: string; date?: undefined } | { date: string; dateTime?: undefined };
export type CalendarEvent = { summary: string; description: string; start: When; end: When };

export type Result = { kind: "created" | "updated" | "removed" | "auth" | "failed"; eventId?: string | null };

export interface Driver {
  put(key: string, event: CalendarEvent, existingId: string | null, isNew: boolean): Promise<Result>;
  remove(key: string, existingId: string | null): Promise<Result>;
}

const ok = (s: number) => s >= 200 && s < 300;
const gone = (s: number) => s === 404 || s === 410;

async function call(token: string, method: string, url: string, body?: unknown): Promise<{ status: number; auth: boolean }> {
  try {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 401) return { status: 401, auth: true };
    if (res.status !== 403) return { status: res.status, auth: false };
    const text = await res.text().catch(() => "");
    return { status: 403, auth: /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|forbiddenForNonOrganizer/i.test(text) };
  } catch {
    return { status: 0, auth: false };
  }
}

function googleDriver(token: string): Driver {
  return {
    async put(id, event, _existingId, isNew) {
      const insert = () => call(token, "POST", API, { id, ...event });
      const patch = () => call(token, "PATCH", `${API}/${id}`, event);
      const first = await (isNew ? insert() : patch());
      if (ok(first.status)) return { kind: isNew ? "created" : "updated" };
      if (first.auth) return { kind: "auth" };
      const retry = isNew ? first.status === 409 : gone(first.status);
      if (!retry) return { kind: "failed" };
      const second = await (isNew ? patch() : insert());
      if (ok(second.status)) return { kind: isNew ? "updated" : "created" };
      return { kind: second.auth ? "auth" : "failed" };
    },
    async remove(id) {
      const r = await call(token, "DELETE", `${API}/${id}`);
      if (ok(r.status) || gone(r.status)) return { kind: "removed" };
      return { kind: r.auth ? "auth" : "failed" };
    },
  };
}

const outlookWhen = (w: When) => ({ dateTime: (w.dateTime ?? `${w.date}T00:00:00`).slice(0, 19), timeZone: "UTC" });

export function outlookBody(event: CalendarEvent) {
  return outlookEventBody({
    subject: event.summary,
    body: event.description,
    start: outlookWhen(event.start),
    end: outlookWhen(event.end),
    isAllDay: Boolean(event.start.date),
    free: true,
    remindMinutesBefore: event.start.date ? 0 : 1440,
  });
}

async function graph(token: string, method: string, path: string, body?: unknown): Promise<{ status: number; id: string | null }> {
  try {
    const r = await graphWrite<{ id?: string }>(token, method, path, body);
    return { status: r.status, id: r.data?.id ?? null };
  } catch (err) {
    return { status: err instanceof GraphError ? err.status : 0, id: null };
  }
}

function outlookDriver(token: string): Driver {
  const create = async (key: string, event: CalendarEvent): Promise<Result> => {
    const r = await graph(token, "POST", "/me/events", { ...outlookBody(event), transactionId: key });
    if (ok(r.status) && r.id) return { kind: "created", eventId: r.id };
    return { kind: r.status === 401 || r.status === 403 ? "auth" : "failed" };
  };
  return {
    async put(key, event, existingId) {
      if (!existingId) return create(key, event);
      const r = await graph(token, "PATCH", `/me/events/${encodeURIComponent(existingId)}`, outlookBody(event));
      if (ok(r.status)) return { kind: "updated", eventId: existingId };
      if (r.status === 401 || r.status === 403) return { kind: "auth" };
      return gone(r.status) ? create(key, event) : { kind: "failed" };
    },
    async remove(_key, existingId) {
      if (!existingId) return { kind: "removed" };
      const r = await graph(token, "DELETE", `/me/events/${encodeURIComponent(existingId)}`);
      if (ok(r.status) || gone(r.status)) return { kind: "removed" };
      return { kind: r.status === 401 || r.status === 403 ? "auth" : "failed" };
    },
  };
}

export async function driverFor(userId: string): Promise<Driver | null> {
  if ((await calendarSourceFor(userId)) === "outlook") {
    const { accessToken } = await getMicrosoftAccessToken(userId, "calendar_write");
    return accessToken ? outlookDriver(accessToken) : null;
  }
  const { accessToken } = await getGoogleAccessToken(userId, "calendar");
  return accessToken ? googleDriver(accessToken) : null;
}

export async function syncStudyCalendar(
  scope: Scope,
  opts: { ids?: string[] } = {}
): Promise<{ connected: boolean; added: number; updated: number }> {
  const driver = await driverFor(scope.userId);
  if (!driver) return { connected: false, added: 0, updated: 0 };

  const started = Date.now();
  const rows = await prisma.assignment.findMany({
    where: {
      ...ownWhere(scope),
      ...(opts.ids
        ? { id: { in: opts.ids } }
        : { OR: [{ dueAt: { gte: new Date(started - DAY) } }, { calendarSig: { not: null }, updatedAt: { gte: new Date(started - 7 * DAY) } }] }),
    },
    select: { id: true, title: true, dueAt: true, doneAt: true, calendarSig: true, calendarEventId: true, course: { select: { code: true, name: true } } },
    orderBy: { dueAt: "asc" },
    take: 500,
  });

  let added = 0;
  let updated = 0;
  let attempts = 0;
  let failures = 0;
  for (const a of rows) {
    if (attempts >= MAX_PER_RUN || failures >= MAX_FAILURES_IN_A_ROW || Date.now() - started > TIME_BUDGET_MS) break;

    let result: Result;
    let sig: string | null;
    if (a.doneAt) {
      if (a.calendarSig === null) continue;
      attempts++;
      result = await driver.remove(studyEventId(a.id), a.calendarEventId);
      sig = null;
    } else {
      const event = studyEvent(a);
      sig = studySig(event);
      if (a.calendarSig === sig) continue;
      if (a.calendarSig === null && a.dueAt.getTime() < started) continue;
      attempts++;
      result = await driver.put(studyEventId(a.id), event, a.calendarEventId, a.calendarSig === null);
    }

    if (result.kind === "auth") return { connected: false, added, updated };
    if (result.kind === "failed") {
      failures++;
      continue;
    }
    failures = 0;
    if (result.kind === "created") added++;
    else updated++;
    const eventId = result.kind === "removed" ? null : result.eventId ?? a.calendarEventId;
    await prisma.assignment.updateMany({ where: { id: a.id, ...ownWhere(scope) }, data: { calendarSig: sig, calendarEventId: eventId } });
  }
  return { connected: true, added, updated };
}

export async function removeStudyEvent(userId: string, assignmentId: string, eventId: string | null = null): Promise<void> {
  const driver = await driverFor(userId);
  if (!driver) return;
  await driver.remove(studyEventId(assignmentId), eventId);
}
