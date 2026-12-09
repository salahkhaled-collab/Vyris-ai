import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ownWhere, studyScope } from "@/lib/study-server";
import { MoodleError, runMoodleSync } from "@/lib/moodle-server";
import { consume, HOUR } from "@/lib/rate-limit";

export const maxDuration = 60;

export async function POST() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const link = await prisma.moodleLink.findFirst({ where: ownWhere(scope), select: { url: true } });
  if (!link) return NextResponse.json({ error: "not_connected", message: "Connect Moodle first." }, { status: 400 });
  if (!(await consume(`moodle:${scope.userId}`, 30, HOUR))) {
    return NextResponse.json({ error: "rate_limited", message: "Too many syncs. Wait a bit and try again." }, { status: 429 });
  }
  try {
    return NextResponse.json(await runMoodleSync(scope, link.url));
  } catch (e) {
    return NextResponse.json({ error: "sync_failed", message: e instanceof MoodleError ? e.message : "Couldn't sync Moodle." }, { status: 502 });
  }
}
