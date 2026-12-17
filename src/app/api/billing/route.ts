import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/workspace";
import { OUTLOOK_PROVIDER } from "@/lib/microsoft";
import { billingEnabled, effectivePlan, isMailAccount, limitsForPlan, paddleEnvironment, proposalsThisMonth, seatsUsed } from "@/lib/billing";

export const dynamic = "force-dynamic";

const finite = (n: number) => (Number.isFinite(n) ? n : null);

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const ws = await getActiveWorkspace(session.user.id);
  const enabled = billingEnabled();
  const isOwner = ws.role === "OWNER";
  if (!enabled) {
    return NextResponse.json({ enabled, isOwner, workspaceName: ws.name, plan: "FREE", status: null, trialEndsAt: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, hasSubscription: false, limits: null, usage: null, checkout: null });
  }
  const [row, proposals, seats, accounts] = await Promise.all([
    prisma.subscription.findUnique({ where: { workspaceId: ws.workspaceId } }),
    proposalsThisMonth(ws.workspaceId),
    seatsUsed(ws.workspaceId, ws.teamId),
    prisma.account.findMany({ where: { userId: session.user.id, provider: { in: ["google", OUTLOOK_PROVIDER] } }, select: { provider: true, scope: true } }),
  ]);
  const plan = effectivePlan(row);
  const limits = limitsForPlan(plan);
  return NextResponse.json({
    enabled,
    isOwner,
    workspaceName: ws.name,
    plan,
    status: row?.status ?? null,
    trialEndsAt: row?.trialEndsAt ?? null,
    currentPeriodEnd: row?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: row?.cancelAtPeriodEnd ?? false,
    hasSubscription: Boolean(row?.paddleCustomerId && plan !== "FREE"),
    limits: { inboxes: finite(limits.inboxes), proposalsPerMonth: finite(limits.proposalsPerMonth), seats: finite(limits.seats) },
    usage: { inboxes: accounts.filter((a) => isMailAccount(a, OUTLOOK_PROVIDER)).length, proposalsThisMonth: proposals, seats },
    checkout: isOwner
      ? {
          token: process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN,
          environment: paddleEnvironment(),
          prices: { PRO: process.env.PADDLE_PRICE_PRO, TEAM: process.env.PADDLE_PRICE_TEAM },
          workspaceId: ws.workspaceId,
          email: session.user.email ?? null,
        }
      : null,
  });
}
