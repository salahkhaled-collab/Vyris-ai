import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";

export const dynamic = "force-dynamic";

const LIST_CAP = 30;

async function mine() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return null;
  const scope = await getScope(session.user.id);
  return { userId: scope.userId, OR: [{ workspaceId: scope.workspaceId }, { workspaceId: null }] };
}

export async function GET() {
  const where = await mine();
  if (!where) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: LIST_CAP,
      select: { id: true, kind: true, title: true, body: true, link: true, readAt: true, createdAt: true },
    }),
    prisma.notification.count({ where: { ...where, readAt: null } }),
  ]);
  return NextResponse.json({ items, unread });
}

export async function PATCH(req: NextRequest) {
  const where = await mine();
  if (!where) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { ids?: unknown; all?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((x): x is string => typeof x === "string").slice(0, 100) : [];
  if (body?.all !== true && ids.length === 0) return NextResponse.json({ error: "invalid", message: "Say which notifications to mark read." }, { status: 400 });
  const r = await prisma.notification.updateMany({
    where: { ...where, readAt: null, ...(body?.all === true ? {} : { id: { in: ids } }) },
    data: { readAt: new Date() },
  });
  return NextResponse.json({ ok: true, updated: r.count });
}
