import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace } from "@/lib/workspace";
import { billingEnabled, createPortalSession } from "@/lib/billing";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  if (!billingEnabled()) return NextResponse.json({ error: "billing_off", message: "Paid plans are coming soon." }, { status: 404 });
  const ws = await getActiveWorkspace(session.user.id);
  if (ws.role !== "OWNER") {
    return NextResponse.json({ error: "forbidden", message: "Only the workspace owner can manage billing." }, { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action === "cancel" ? "cancel" : "manage";
  const row = await prisma.subscription.findUnique({ where: { workspaceId: ws.workspaceId } });
  if (!row?.paddleCustomerId) {
    return NextResponse.json({ error: "no_subscription", message: "This workspace has no subscription yet." }, { status: 404 });
  }
  const urls = await createPortalSession(row.paddleCustomerId, row.paddleSubscriptionId).catch(() => null);
  if (!urls) return NextResponse.json({ error: "portal_failed", message: "Couldn't open the billing portal. Try again." }, { status: 502 });
  const url = action === "cancel" ? urls.cancel ?? urls.overview : urls.view ?? urls.overview;
  return NextResponse.json({ url });
}
