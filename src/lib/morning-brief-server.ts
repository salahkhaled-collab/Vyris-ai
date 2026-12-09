import { eventKind } from "@/lib/event-kind";
import { prisma } from "@/lib/prisma";
import { scopeFilter } from "@/lib/ai/scope";
import { getScope } from "@/lib/task-access";
import { loadAttention } from "@/lib/attention-server";
import { loadRiskSignals } from "@/lib/risk-signals-server";
import { getGoogleAccessToken, GoogleReconnectNeeded, withGoogleToken } from "@/lib/google-token";
import { findUnansweredThreads, getMailboxAddressStrict } from "@/lib/gmail";
import {
  GRAPH_TIMEOUT_MS,
  OutlookReconnectNeeded,
  findOutlookUnansweredThreads,
  getOutlookMailboxAddress,
  mailSourceFor,
  withMicrosoftToken,
} from "@/lib/microsoft";
import { calendarWindow, safeTimeZone } from "@/lib/calendar";
import { companyHint, matchProjects } from "@/lib/meeting-brief";
import { buildBrief, type BriefMeeting, type MorningBrief } from "@/lib/morning-brief";
import { loadOpenCommitments } from "@/lib/commitments-server";
import type { Unanswered } from "@/lib/unanswered";

const GOOGLE_TIMEOUT_MS = 10_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

export async function todaysMeetings(
  userId: string,
  timeZone: string,
  now: Date,
  projects: { title: string }[]
): Promise<BriefMeeting[] | null> {
  const { accessToken } = await getGoogleAccessToken(userId, "calendar");
  if (!accessToken) return null;
  const { start, end } = calendarWindow("today", now, timeZone);
  const params = new URLSearchParams({
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "20",
  });
  const res = await fetch(`https://www.googleapis.com/calendar/v3/calendars/primary/events?${params}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    items?: {
      summary?: string;
      status?: string;
      start?: { dateTime?: string; date?: string };
      attendees?: { email?: string; self?: boolean; resource?: boolean; responseStatus?: string }[];
      hangoutLink?: string;
      conferenceData?: unknown;
      extendedProperties?: { private?: Record<string, string> };
    }[];
  };
  return (data.items ?? [])
    .filter((e) => e.status !== "cancelled")
    .filter((e) => !(e.attendees ?? []).some((a) => a.self && a.responseStatus === "declined"))
    .map((e) => {
      const attendees = (e.attendees ?? [])
        .filter((a) => !a.self && !a.resource && a.email)
        .map((a) => (a.email as string).toLowerCase());
      const title = (e.summary ?? "(No title)").replace(/[<>]/g, " ").slice(0, 120);
      const companies = attendees.map(companyHint).filter((c): c is string => Boolean(c));
      const match = matchProjects(projects, title, companies)[0];
      return {
        title,
        start: e.start?.dateTime ?? e.start?.date ?? "",
        allDay: !e.start?.dateTime,
        attendees,
        project: match?.title ?? null,
        kind: eventKind(e),
      };
    });
}

export type InboxStatus = "ok" | "not_connected" | "failed" | "not_checked";

export async function unansweredFor(userId: string, now: Date): Promise<{ list: Unanswered[] | null; status: InboxStatus }> {
  try {
    if ((await mailSourceFor(userId)) === "outlook") {
      const result = await withMicrosoftToken(userId, "mail", async (accessToken) => {
        const me = await getOutlookMailboxAddress(accessToken);
        if (!me) return null;
        return withTimeout(findOutlookUnansweredThreads(accessToken, me, now), GRAPH_TIMEOUT_MS);
      });
      if ("error" in result) return { list: null, status: "not_connected" };
      return result.value ? { list: result.value, status: "ok" } : { list: null, status: "failed" };
    }
    const result = await withGoogleToken(userId, "gmail", async (accessToken) => {
      const me = await getMailboxAddressStrict(accessToken);
      if (!me) return null;
      return withTimeout(findUnansweredThreads(accessToken, me, now), GOOGLE_TIMEOUT_MS);
    });
    if ("error" in result) return { list: null, status: "not_connected" };
    return result.value ? { list: result.value, status: "ok" } : { list: null, status: "failed" };
  } catch (err) {
    if (err instanceof GoogleReconnectNeeded || err instanceof OutlookReconnectNeeded) return { list: null, status: "not_connected" };
    console.error("[brief] unanswered-email check failed:", err);
    return { list: null, status: "failed" };
  }
}

export interface LoadedBrief {
  brief: MorningBrief;
  timeZone: string;
  workspaceId: string;
  inbox: InboxStatus;
}

export async function loadBrief(
  userId: string,
  now: Date = new Date(),
  opts: { withInbox?: boolean } = {}
): Promise<LoadedBrief> {
  const scope = await getScope(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { timeZone: true } }).catch(() => null);
  const timeZone = safeTimeZone(user?.timeZone);
  const projects = await prisma.project
    .findMany({ where: { ...scopeFilter(scope), status: "ACTIVE" }, select: { title: true }, take: 50 })
    .catch(() => [] as { title: string }[]);

  const [report, signals, meetings, unanswered, commitments] = await Promise.all([
    loadAttention(scope, now),
    loadRiskSignals(scope, now).catch(() => null),
    withTimeout(todaysMeetings(userId, timeZone, now, projects).catch(() => null), GOOGLE_TIMEOUT_MS),
    opts.withInbox ? unansweredFor(userId, now) : Promise.resolve({ list: null, status: "not_checked" as const }),
    loadOpenCommitments(scope, now, timeZone),
  ]);

  return {
    timeZone,
    workspaceId: scope.workspaceId,
    inbox: unanswered.status,
    brief: buildBrief({
      report,
      meetings,
      unanswered: unanswered.list,
      changes: signals?.unusualChanges ?? [],
      goals: signals?.objectivesBehind ?? [],
      commitments,
      now,
      timeZone,
    }),
  };
}
