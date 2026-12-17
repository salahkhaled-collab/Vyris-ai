import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { scopeFilter } from "@/lib/ai/scope";
import { getScope } from "@/lib/task-access";
import { getActiveWorkspace } from "@/lib/workspace";
import { consume, MINUTE } from "@/lib/rate-limit";
import { countPending, listPending, scanMailbox } from "@/lib/email-tasks-server";
import { isDemoWorkspace } from "@/lib/demo";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const scope = await getScope(session.user.id);
  if (req.nextUrl.searchParams.get("count") === "1") return NextResponse.json({ count: await countPending(scope) });
  const [items, projects, state, demo] = await Promise.all([
    listPending(scope),
    prisma.project.findMany({ where: { ...scopeFilter(scope), status: "ACTIVE" }, select: { id: true, title: true }, orderBy: { title: "asc" }, take: 200 }),
    prisma.emailScanState.findUnique({ where: { userId: scope.userId }, select: { scannedAt: true } }),
    isDemoWorkspace(scope.workspaceId),
  ]);
  return NextResponse.json({ items, projects, scannedAt: state?.scannedAt ?? null, demo });
}

const MESSAGES: Record<string, string | null> = {
  ok: null,
  no_mail: "Connect Gmail or Outlook in the Inbox so Vyris can read new email.",
  ai_off: "The AI isn't configured, so new email can't be read yet.",
  limited: "Vyris has read a lot of email today. It will continue later.",
  plan_limit: "You've used this month's 50 email suggestions on the Free plan. New email waits until you upgrade in Settings → Billing or the month resets.",
  ai_unreadable: "The AI's answer couldn't be read. Vyris will try again later.",
};

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const ws = await getActiveWorkspace(session.user.id);
  if (ws.mode === "STUDENT") return NextResponse.json({ error: "work_only", message: "Email review is for work workspaces." }, { status: 400 });
  if (await isDemoWorkspace(ws.workspaceId)) return NextResponse.json({ status: "demo", proposed: 0, message: "This is the demo workspace, so it only shows sample email." });
  if (!(await consume(`email-scan-open:${session.user.id}`, 1, 2 * MINUTE))) {
    return NextResponse.json({ status: "recent", proposed: 0, message: null });
  }
  try {
    const r = await scanMailbox({ userId: session.user.id, workspaceId: ws.workspaceId, teamId: ws.teamId, role: ws.role });
    return NextResponse.json({ ...r, message: MESSAGES[r.status] ?? null });
  } catch (err) {
    console.error("[email-review] scan failed:", err);
    return NextResponse.json({ error: "scan_failed", message: "Couldn't check your email right now." }, { status: 502 });
  }
}
