import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { validateBot } from "@/lib/bots";
import { botSelect } from "@/lib/bots-server";

/** Only the owner edits or deletes a bot, and only inside the active workspace. */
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
  const checked = validateBot(await req.json().catch(() => null));
  if (!checked.ok) return NextResponse.json({ error: "invalid_body", message: checked.error }, { status: 400 });
  const updated = await prisma.bot.update({ where: { id: bot.id }, data: checked.value, select: botSelect });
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
