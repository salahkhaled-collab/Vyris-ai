import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { validateBot } from "@/lib/bots";
import { validateSchedule } from "@/lib/bot-schedule";
import { botSelect } from "@/lib/bots-server";

async function ownBot(userId: string, id: string) {
  const scope = await getScope(userId);
  const bot = await prisma.bot.findFirst({ where: { id, workspaceId: scope.workspaceId, ownerId: scope.userId }, select: { id: true } });
  return { scope, bot };
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const { bot } = await ownBot(session.user.id, params.id);
  if (!bot) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (body && typeof body.paused === "boolean" && Object.keys(body).length === 1) {
    const updated = await prisma.bot.update({ where: { id: bot.id }, data: { paused: body.paused }, select: botSelect });
    return NextResponse.json({ bot: { ...updated, mine: true } });
  }
  const checked = validateBot(body);
  if (!checked.ok) return NextResponse.json({ error: "invalid_body", message: checked.error }, { status: 400 });
  let schedule = {};
  if (body && "schedule" in body) {
    const s = validateSchedule(body.schedule);
    if (!s.ok) return NextResponse.json({ error: "invalid_body", message: s.error }, { status: 400 });
    schedule = s.value
      ? { scheduleKind: s.value.kind, scheduleHour: s.value.hour, scheduleDay: s.value.day, scheduleTask: s.value.task }
      : { scheduleKind: null, scheduleHour: null, scheduleDay: null, scheduleTask: null };
  }
  const updated = await prisma.bot.update({ where: { id: bot.id }, data: { ...checked.value, ...schedule }, select: botSelect });
  return NextResponse.json({ bot: { ...updated, mine: true } });
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const { bot } = await ownBot(session.user.id, params.id);
  if (!bot) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await prisma.bot.delete({ where: { id: bot.id } });
  return NextResponse.json({ deleted: true });
}
