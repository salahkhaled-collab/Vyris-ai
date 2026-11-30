// POST /api/workspaces/switch { workspaceId }: open another workspace you belong to.
// Membership is checked on the server; an id alone grants nothing.

import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { setActiveWorkspaceTx } from "@/lib/workspace";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;

  const body = (await req.json().catch(() => null)) as { workspaceId?: unknown } | null;
  const workspaceId = body?.workspaceId;
  if (typeof workspaceId !== "string" || !workspaceId || workspaceId.length > 100) {
    return NextResponse.json({ error: "invalid_workspace" }, { status: 400 });
  }

  const active = await prisma.$transaction((tx) => setActiveWorkspaceTx(tx, userId, workspaceId));
  if (!active) {
    // Same answer whether it doesn't exist or isn't yours.
    return NextResponse.json({ error: "not_found", message: "That workspace wasn't found." }, { status: 404 });
  }
  return NextResponse.json({ workspace: active });
}
