import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { scopeFilter } from "@/lib/ai/scope";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const scope = await getScope(session.user.id);

  const bets = await prisma.strategicBet.findMany({
    where: {
      ...scopeFilter(scope),
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json(bets);
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const scope = await getScope(session.user.id);

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  if (!body.title || !body.signal || !body.horizon) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }

  const bet = await prisma.strategicBet.create({
    data: {
      title: body.title.trim(),
      signal: body.signal.trim(),
      horizon: body.horizon.trim(),
      status: body.status ?? "ON_TRACK",
      ownerId: session.user.id,
      // Never trust a workspace or teamId from the client: both come from the
      // caller's active workspace.
      workspaceId: scope.workspaceId,
      teamId: body.shareWithTeam ? scope.teamId : null,
    },
  });

  return NextResponse.json(bet, { status: 201 });
}
