import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { MAX_BOTS_PER_USER, BOT_TEMPLATES, validateBot } from "@/lib/bots";
import { botAccessWhere, botSelect } from "@/lib/bots-server";
import { validateSchedule } from "@/lib/bot-schedule";
import { DEFAULT_SCHEDULES, isRuleBot } from "@/lib/bots-rules";
import { seedDefaultBots } from "@/lib/bots-rules-server";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const me = await prisma.user.findUnique({ where: { id: scope.userId }, select: { botsSeededAt: true } });
  if (me && !me.botsSeededAt) await seedDefaultBots(scope.userId, scope.workspaceId).catch((err) => console.error("[bots] setup failed:", err));
  const bots = await prisma.bot.findMany({ where: botAccessWhere(scope), orderBy: { createdAt: "asc" }, take: 200, select: botSelect });
  return NextResponse.json({ bots: bots.map((b) => ({ ...b, mine: b.ownerId === scope.userId })) });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;

  const tpl = typeof body?.template === "string" ? BOT_TEMPLATES.find((t) => t.id === body.template) : undefined;
  if (body?.template !== undefined && !tpl) return NextResponse.json({ error: "invalid_body", message: "Unknown template." }, { status: 400 });
  const checked = validateBot(tpl ? { ...tpl, shared: false } : body);
  if (!checked.ok) return NextResponse.json({ error: "invalid_body", message: checked.error }, { status: 400 });

  const preset = tpl && isRuleBot(tpl.id) ? { ...DEFAULT_SCHEDULES[tpl.id], task: tpl.description } : null;
  const sched = validateSchedule(tpl ? preset : body?.schedule ?? null);
  if (!sched.ok) return NextResponse.json({ error: "invalid_body", message: sched.error }, { status: 400 });
  const schedule = sched.value ? { scheduleKind: sched.value.kind, scheduleHour: sched.value.hour, scheduleDay: sched.value.day, scheduleTask: sched.value.task } : {};

  if ((await prisma.bot.count({ where: { ownerId: scope.userId, workspaceId: scope.workspaceId } })) >= MAX_BOTS_PER_USER) {
    return NextResponse.json({ error: "too_many", message: `You can have up to ${MAX_BOTS_PER_USER} bots.` }, { status: 400 });
  }
  const bot = await prisma.bot.create({
    data: { ...checked.value, ...schedule, template: tpl?.id ?? null, workspaceId: scope.workspaceId, ownerId: scope.userId },
    select: botSelect,
  });
  return NextResponse.json({ bot: { ...bot, mine: true } }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (typeof body?.paused !== "boolean") return NextResponse.json({ error: "invalid_body", message: "Say whether to pause or resume." }, { status: 400 });
  const r = await prisma.bot.updateMany({ where: { ownerId: scope.userId, workspaceId: scope.workspaceId }, data: { paused: body.paused } });
  return NextResponse.json({ updated: r.count, paused: body.paused });
}
