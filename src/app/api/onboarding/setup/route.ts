import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { cleanSetupNames, setupCopy } from "@/lib/onboarding";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;

  const body = (await req.json().catch(() => null)) as { names?: unknown } | null;
  const names = cleanSetupNames(body?.names);
  const scope = await getScope(userId);
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { onboardingAnswers: true } });
  const answers = (user?.onboardingAnswers ?? {}) as Record<string, unknown>;
  const { clients } = setupCopy(typeof answers.workRole === "string" ? answers.workRole : undefined);

  const existing = await prisma.project.findMany({
    where: { workspaceId: scope.workspaceId, ownerId: userId },
    select: { title: true },
  });
  const taken = new Set(existing.map((p) => p.title.toLowerCase()));
  const fresh = names.filter((n) => !taken.has(n.toLowerCase()));

  await prisma.$transaction(async (tx) => {
    for (const title of fresh) {
      await tx.project.create({ data: { title, status: "ACTIVE", ownerId: userId, workspaceId: scope.workspaceId } });
    }
    if (clients && fresh.length) {
      await tx.contact.createMany({ data: fresh.map((name) => ({ name, company: name, tag: "Client", ownerId: userId, workspaceId: scope.workspaceId })) });
    }
    await tx.user.update({ where: { id: userId }, data: { onboarded: true } });
  });

  return NextResponse.json({ created: fresh.length });
}
