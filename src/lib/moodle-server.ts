import { lookup } from "node:dns/promises";
import { prisma } from "@/lib/prisma";
import { ownWhere } from "@/lib/study-server";
import { isPrivateIp, parseIcs, planSync } from "@/lib/moodle";
import { syncStudyCalendar } from "@/lib/study-calendar";
import type { Scope } from "@/lib/ai/scope";

const MAX_BYTES = 3_000_000;
const MAX_COURSES = 100;
const MAX_ASSIGNMENTS = 2000;

export class MoodleError extends Error {}

export async function fetchMoodleCalendar(url: string): Promise<string> {
  const host = new URL(url).hostname;
  const addrs = await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new MoodleError(`Couldn't find ${host}. Check the link.`);
  if (addrs.some((a) => isPrivateIp(a.address))) throw new MoodleError(`${host} can't be reached from Vyris.`);
  let res: Response;
  try {
    res = await fetch(url, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
      headers: { accept: "text/calendar" },
    });
  } catch {
    throw new MoodleError("Moodle didn't answer. Try again in a minute.");
  }
  if (!res.ok) throw new MoodleError(`Moodle answered ${res.status}. Make a new calendar link and paste it again.`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new MoodleError("That calendar is too big.");
  const buf = await res.arrayBuffer();
  if (buf.byteLength > MAX_BYTES) throw new MoodleError("That calendar is too big.");
  const text = new TextDecoder().decode(buf);
  if (!text.includes("BEGIN:VCALENDAR")) {
    throw new MoodleError("That link didn't return a calendar. Make a new calendar link in Moodle and paste it again.");
  }
  return text;
}

export async function syncMoodle(scope: Scope, url: string): Promise<{ added: number; updated: number }> {
  const events = parseIcs(await fetchMoodleCalendar(url));
  const ids = events.map((e) => `moodle:${e.uid}`.slice(0, 300));
  const existing = await prisma.assignment.findMany({
    where: { ...ownWhere(scope), externalId: { in: ids } },
    select: { externalId: true },
  });
  const plan = planSync(events, new Set(existing.map((e) => e.externalId!)), new Date());

  const courses = await prisma.course.findMany({ where: ownWhere(scope), select: { id: true, name: true, code: true } });
  const byKey = new Map<string, string>();
  for (const c of courses) {
    byKey.set(c.name.toLowerCase(), c.id);
    if (c.code) byKey.set(c.code.toLowerCase(), c.id);
  }
  let courseCount = courses.length;
  const courseIdFor = async (c: { name: string; code: string } | null) => {
    if (!c) return null;
    const hit = byKey.get(c.code.toLowerCase()) ?? byKey.get(c.name.toLowerCase());
    if (hit) return hit;
    if (courseCount >= MAX_COURSES) return null;
    const made = await prisma.course.create({ data: { ...ownWhere(scope), name: c.name, code: c.code }, select: { id: true } });
    courseCount++;
    byKey.set(c.code.toLowerCase(), made.id);
    byKey.set(c.name.toLowerCase(), made.id);
    return made.id;
  };

  let room = MAX_ASSIGNMENTS - (await prisma.assignment.count({ where: ownWhere(scope) }));
  let added = 0;
  let updated = 0;
  for (const p of plan) {
    if (p.exists) {
      await prisma.assignment.updateMany({
        where: { ...ownWhere(scope), externalId: p.externalId },
        data: { title: p.title, dueAt: p.dueAt },
      });
      updated++;
    } else if (room > 0) {
      await prisma.assignment.create({
        data: { ...ownWhere(scope), externalId: p.externalId, title: p.title, dueAt: p.dueAt, courseId: await courseIdFor(p.course) },
      });
      room--;
      added++;
    }
  }
  return { added, updated };
}

export async function runMoodleSync(scope: Scope, url: string) {
  try {
    const result = await syncMoodle(scope, url);
    await prisma.moodleLink.updateMany({ where: ownWhere(scope), data: { lastSyncAt: new Date(), lastError: null } });
    await syncStudyCalendar(scope).catch(() => null);
    return result;
  } catch (e) {
    const message = e instanceof MoodleError ? e.message : "Couldn't sync Moodle. Try again.";
    await prisma.moodleLink.updateMany({ where: ownWhere(scope), data: { lastError: message } }).catch(() => {});
    throw new MoodleError(message);
  }
}
