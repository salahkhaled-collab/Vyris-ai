import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ownWhere, studyScope } from "@/lib/study-server";
import { checkMoodleUrl } from "@/lib/moodle";
import { MoodleError, syncMoodle } from "@/lib/moodle-server";
import { consume, HOUR } from "@/lib/rate-limit";

export const maxDuration = 60;

export async function GET() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const link = await prisma.moodleLink.findFirst({ where: ownWhere(scope) });
  if (!link) return NextResponse.json({ connected: false });
  return NextResponse.json({
    connected: true,
    host: new URL(link.url).hostname,
    lastSyncAt: link.lastSyncAt,
    lastError: link.lastError,
  });
}

export async function PUT(req: NextRequest) {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  const body = await req.json().catch(() => null);
  const checked = checkMoodleUrl(body?.url);
  if ("error" in checked) return NextResponse.json({ error: "bad_url", message: checked.error }, { status: 400 });
  if (!(await consume(`moodle:${scope.userId}`, 30, HOUR))) {
    return NextResponse.json({ error: "rate_limited", message: "Too many tries. Wait a bit and try again." }, { status: 429 });
  }
  try {
    const result = await syncMoodle(scope, checked.url);
    const now = new Date();
    await prisma.moodleLink.upsert({
      where: { userId_workspaceId: ownWhere(scope) },
      create: { ...ownWhere(scope), url: checked.url, lastSyncAt: now },
      update: { url: checked.url, lastSyncAt: now, lastError: null },
    });
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof MoodleError ? e.message : "Couldn't reach Moodle. Try again.";
    return NextResponse.json({ error: "sync_failed", message }, { status: 400 });
  }
}

export async function DELETE() {
  const scope = await studyScope();
  if (scope instanceof NextResponse) return scope;
  await prisma.moodleLink.deleteMany({ where: ownWhere(scope) });
  return NextResponse.json({ ok: true });
}
