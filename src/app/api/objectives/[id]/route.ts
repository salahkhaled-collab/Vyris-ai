import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { callerMayDelete } from "@/lib/permissions";
import { getScope } from "@/lib/task-access";
import { canSeeRecord } from "@/lib/ai/scope";

async function canAccessObjective(userId: string, objectiveId: string) {
  const objective = await prisma.objective.findUnique({ where: { id: objectiveId } });
  if (!objective) return { objective: null, allowed: false };

  const scope = await getScope(userId);
  // Another workspace's record is reported as not found, not forbidden.
  if (objective.workspaceId !== scope.workspaceId) return { objective: null, allowed: false, scope };
  const allowed = canSeeRecord(objective, scope);

  return { objective, allowed, scope };
}

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { objective, allowed, scope } = await canAccessObjective(session.user.id, params.id);
  if (!objective) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (!allowed) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!(await callerMayDelete(scope, objective))) {
    return NextResponse.json(
      { error: "forbidden", message: "Only the person who created this, or a team admin, can delete it." },
      { status: 403 }
    );
  }

  await prisma.objective.delete({ where: { id: params.id } });

  return NextResponse.json({ deleted: true });
}