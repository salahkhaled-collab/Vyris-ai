import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { consume, DAY } from "@/lib/rate-limit";
import { createDemoWorkspace, deleteDemoWorkspace, findDemoWorkspace } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function me() {
  const session = await getServerSession(authOptions);
  return session?.user?.id ?? null;
}

export async function GET() {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const [id, user] = await Promise.all([
    findDemoWorkspace(userId),
    prisma.user.findUnique({ where: { id: userId }, select: { activeWorkspaceId: true } }),
  ]);
  return NextResponse.json({ exists: Boolean(id), active: Boolean(id && user?.activeWorkspaceId === id) });
}

export async function POST() {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  if (!(await consume(`demo-create:${userId}`, 5, DAY))) {
    return NextResponse.json({ error: "rate_limited", message: "You've made several demo workspaces today. Try again tomorrow." }, { status: 429 });
  }
  try {
    const r = await createDemoWorkspace(userId);
    return NextResponse.json(r, { status: r.created ? 201 : 200 });
  } catch (err) {
    console.error("[demo] create failed:", err);
    return NextResponse.json({ error: "demo_failed", message: "Couldn't create the sample data. Try again." }, { status: 500 });
  }
}

export async function DELETE() {
  const userId = await me();
  if (!userId) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  try {
    const deleted = await deleteDemoWorkspace(userId);
    return NextResponse.json({ deleted });
  } catch (err) {
    console.error("[demo] delete failed:", err);
    return NextResponse.json({ error: "demo_delete_failed", message: "Couldn't delete the demo workspace. Try again." }, { status: 500 });
  }
}
