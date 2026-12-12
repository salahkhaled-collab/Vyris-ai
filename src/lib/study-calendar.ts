import { prisma } from "@/lib/prisma";
import { getGoogleAccessToken } from "@/lib/google-token";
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

export function studySig(event: ReturnType<typeof studyEvent>): string {
  return JSON.stringify([event.summary, event.start.dateTime]);
}

type Result = "created" | "updated" | "removed" | "auth" | "failed";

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

async function putEvent(token: string, assignmentId: string, event: ReturnType<typeof studyEvent>, isNew: boolean): Promise<Result> {
  const id = studyEventId(assignmentId);
  const insert = () => call(token, "POST", API, { id, ...event });
  const patch = () => call(token, "PATCH", `${API}/${id}`, event);

  const first = await (isNew ? insert() : patch());
  if (ok(first.status)) return isNew ? "created" : "updated";
  if (first.auth) return "auth";
  const retry = isNew ? first.status === 409 : gone(first.status);
  if (!retry) return "failed";
  const second = await (isNew ? patch() : insert());
  if (ok(second.status)) return isNew ? "updated" : "created";
  return second.auth ? "auth" : "failed";
}

async function deleteEvent(token: string, assignmentId: string): Promise<Result> {
  const r = await call(token, "DELETE", `${API}/${studyEventId(assignmentId)}`);
  if (ok(r.status) || gone(r.status)) return "removed";
  return r.auth ? "auth" : "failed";
}

export async function syncStudyCalendar(
  scope: Scope,
  opts: { ids?: string[] } = {}
): Promise<{ connected: boolean; added: number; updated: number }> {
  const { accessToken } = await getGoogleAccessToken(scope.userId, "calendar");
  if (!accessToken) return { connected: false, added: 0, updated: 0 };

  const started = Date.now();
  const rows = await prisma.assignment.findMany({
    where: {
      ...ownWhere(scope),
      ...(opts.ids
        ? { id: { in: opts.ids } }
        : { OR: [{ dueAt: { gte: new Date(started - DAY) } }, { calendarSig: { not: null }, updatedAt: { gte: new Date(started - 7 * DAY) } }] }),
    },
    select: { id: true, title: true, dueAt: true, doneAt: true, calendarSig: true, course: { select: { code: true, name: true } } },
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
      result = await deleteEvent(accessToken, a.id);
      sig = null;
    } else {
      const event = studyEvent(a);
      sig = studySig(event);
      if (a.calendarSig === sig) continue;
      if (a.calendarSig === null && a.dueAt.getTime() < started) continue;
      attempts++;
      result = await putEvent(accessToken, a.id, event, a.calendarSig === null);
    }

    if (result === "auth") return { connected: false, added, updated };
    if (result === "failed") {
      failures++;
      continue;
    }
    failures = 0;
    if (result === "created") added++;
    else updated++;
    await prisma.assignment.updateMany({ where: { id: a.id, ...ownWhere(scope) }, data: { calendarSig: sig } });
  }
  return { connected: true, added, updated };
}

export async function removeStudyEvent(userId: string, assignmentId: string): Promise<void> {
  const { accessToken } = await getGoogleAccessToken(userId, "calendar");
  if (!accessToken) return;
  await deleteEvent(accessToken, assignmentId);
}
