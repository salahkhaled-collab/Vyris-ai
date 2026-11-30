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

  const risks = await prisma.risk.findMany({
    where: {
      ...scopeFilter(scope),
    },
    orderBy: [{ severity: "desc" }, { createdAt: "desc" }],
  });

  return NextResponse.json({ risks });
}

const VALID_SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  if (!body.title?.trim() || !body.description?.trim()) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }

  if (body.severity && !VALID_SEVERITIES.includes(body.severity)) {
    return NextResponse.json({ error: "invalid_severity" }, { status: 400 });
  }

  const scope = await getScope(session.user.id);

  const risk = await prisma.risk.create({
    data: {
      title: body.title.trim(),
      description: body.description.trim(),
      severity: body.severity ?? "MEDIUM",
      status: "OPEN",
      ownerId: session.user.id,
      workspaceId: scope.workspaceId,
      teamId: body.shareWithTeam ? scope.teamId : null,
    },
  });

  return NextResponse.json(risk, { status: 201 });
}
