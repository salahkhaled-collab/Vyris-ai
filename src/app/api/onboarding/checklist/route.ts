import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { ownedFilter, scopeFilter } from "@/lib/ai/scope";
import { getScope } from "@/lib/task-access";
import { hasFeatureScopes } from "@/lib/google-scopes";
import { hasOutlookScope, OUTLOOK_PROVIDER } from "@/lib/microsoft";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;
  const scope = await getScope(userId);

  const [account, outlook, project, digest, push, user, approved, others, invite] = await Promise.all([
    prisma.account.findFirst({ where: { userId, provider: "google" }, select: { scope: true } }),
    prisma.account.findFirst({ where: { userId, provider: OUTLOOK_PROVIDER }, select: { scope: true } }),
    prisma.project.findFirst({ where: scopeFilter(scope), select: { id: true } }),
    prisma.automationRule.findFirst({
      where: { ...ownedFilter(scope), trigger: "daily_digest", status: "ACTIVE" },
      select: { id: true },
    }),
    prisma.pushSubscription.findFirst({ where: { userId }, select: { id: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { taskCalendar: true } }),
    prisma.emailProposal.findFirst({ where: { status: "approved", item: { userId, provider: { not: "demo" } } }, select: { id: true } }),
    prisma.workspaceMember.findFirst({ where: { workspaceId: scope.workspaceId, userId: { not: userId } }, select: { userId: true } }),
    prisma.invite.findFirst({ where: { invitedBy: userId }, select: { id: true } }),
  ]);

  const gmail = hasFeatureScopes(account?.scope, "gmail");
  return NextResponse.json({
    gmail,
    calendar: hasFeatureScopes(account?.scope, "calendar"),
    project: Boolean(project),
    digest: Boolean(digest),
    push: Boolean(push),
    inbox: gmail || hasOutlookScope(outlook?.scope, "mail"),
    approved: Boolean(approved),
    calendarSync: user?.taskCalendar === true,
    teammate: Boolean(others || invite),
  });
}
