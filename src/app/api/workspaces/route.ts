// GET  /api/workspaces: the signed-in user's workspaces and which one is open.
// POST /api/workspaces { name, mode }: create a personal workspace (Work or
// Student) and open it. Team workspaces still come from the Team setting and
// invites, so nobody's team changes by accident.

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { consume } from "@/lib/rate-limit";
import {
  cleanWorkspaceName,
  createWorkspaceTx,
  getActiveWorkspace,
  isWorkspaceMode,
  listWorkspaces,
  setActiveWorkspaceTx,
} from "@/lib/workspace";

const MAX_WORKSPACES = 20;
const CREATES_PER_DAY = 10;
const DAY = 86_400_000;

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const active = await getActiveWorkspace(session.user.id);
  const workspaces = await listWorkspaces(session.user.id);
  return NextResponse.json({ activeId: active.workspaceId, workspaces });
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;

  const body = (await req.json().catch(() => null)) as { name?: unknown; mode?: unknown } | null;
  const name = cleanWorkspaceName(body?.name);
  if (!name) {
    return NextResponse.json({ error: "invalid_name", message: "Give the workspace a name (up to 80 characters)." }, { status: 400 });
  }
  if (!isWorkspaceMode(body?.mode)) {
    return NextResponse.json({ error: "invalid_mode", message: "Choose Work or Student." }, { status: 400 });
  }
  const mode = body.mode;

  const count = await prisma.workspaceMember.count({ where: { userId } });
  if (count >= MAX_WORKSPACES) {
    return NextResponse.json({ error: "too_many", message: `You can be in up to ${MAX_WORKSPACES} workspaces.` }, { status: 400 });
  }
  if (!(await consume(`workspace-create:${userId}`, CREATES_PER_DAY, DAY))) {
    return NextResponse.json({ error: "rate_limited", message: "That's a lot of new workspaces today. Try again tomorrow." }, { status: 429 });
  }

  const active = await prisma.$transaction(async (tx) => {
    const created = await createWorkspaceTx(tx, { userId, name, mode, isTeam: false });
    return setActiveWorkspaceTx(tx, userId, created.id);
  });
  return NextResponse.json({ workspace: active }, { status: 201 });
}
