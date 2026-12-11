import { prisma } from "@/lib/prisma";
import { getGoogleAccessToken } from "@/lib/google-token";
import { ownWhere } from "@/lib/study-server";
import type { Scope } from "@/lib/ai/scope";

const API = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const MAX_PER_RUN = 25;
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

type Result = "created" | "updated" | "auth" | "failed";

async function call(token: string, method: string, url: string, body?: unknown): Promise<number> {
  try {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return res.status;
  } catch {
    return 0;
  }
}

async function putEvent(token: string, assignmentId: string, event: ReturnType<typeof studyEvent>, isNew: boolean): Promise<Result> {
  const id = studyEventId(assignmentId);
  const insert = () => call(token, "POST", API, { id, ...event });
  const patch = () => call(token, "PATCH", `${API}/${id}`, event);
  const auth = (s: number) => s === 401 || s === 403;

  if (isNew) {
    const s = await insert();
    if (s >= 200 && s < 300) return "created";
    if (auth(s)) return "auth";
    if (s !== 409) return "failed";
    const p = await patch();
    return p >= 200 && p < 300 ? "updated" : auth(p) ? "auth" : "failed";
  }
  const p = await patch();
  if (p >= 200 && p < 300) return "updated";
  if (auth(p)) return "auth";
  if (p !== 404 && p !== 410) return "failed";
  const s = await insert();
  return s >= 200 && s < 300 ? "created" : auth(s) ? "auth" : "failed";
}

export async function syncStudyCalendar(
  scope: Scope,
  opts: { ids?: string[] } = {}
): Promise<{ connected: boolean; added: number; updated: number }> {
  const { accessToken } = await getGoogleAccessToken(scope.userId, "calendar");
  if (!accessToken) return { connected: false, added: 0, updated: 0 };

  const now = Date.now();
  const rows = await prisma.assignment.findMany({
    where: {
      ...ownWhere(scope),
      dueAt: { gte: new Date(now - DAY) },
      ...(opts.ids && { id: { in: opts.ids } }),
    },
    select: { id: true, title: true, dueAt: true, doneAt: true, calendarSig: true, course: { select: { code: true, name: true } } },
    orderBy: { dueAt: "asc" },
    take: 500,
  });

  let added = 0;
  let updated = 0;
  for (const a of rows) {
    if (added + updated >= MAX_PER_RUN) break;
    const event = studyEvent(a);
    const sig = studySig(event);
    if (a.calendarSig === sig) continue;
    if (a.calendarSig === null && (a.doneAt || a.dueAt.getTime() < now)) continue;
    const result = await putEvent(accessToken, a.id, event, a.calendarSig === null);
    if (result === "auth") return { connected: false, added, updated };
    if (result === "failed") continue;
    if (result === "created") added++;
    else updated++;
    await prisma.assignment.updateMany({ where: { id: a.id, ...ownWhere(scope) }, data: { calendarSig: sig } });
  }
  return { connected: true, added, updated };
}

export async function removeStudyEvent(userId: string, assignmentId: string): Promise<void> {
  const { accessToken } = await getGoogleAccessToken(userId, "calendar");
  if (!accessToken) return;
  await call(accessToken, "DELETE", `${API}/${studyEventId(assignmentId)}`);
}
