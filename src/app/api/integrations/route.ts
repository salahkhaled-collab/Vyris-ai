import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope } from "@/lib/task-access";
import { myCalendarTasksWhere } from "@/lib/task-calendar";
import { BASE_GOOGLE_SCOPES, hasFeatureScopes } from "@/lib/google-scopes";
import { hasOutlookScope, isOutlookConfigured, OUTLOOK_PROVIDER } from "@/lib/microsoft";
import { getActiveWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;
  const scope = await getScope(userId);
  const [ws, google, outlook, user, failing] = await Promise.all([
    getActiveWorkspace(userId),
    prisma.account.findFirst({ where: { userId, provider: "google" }, select: { scope: true } }),
    prisma.account.findFirst({ where: { userId, provider: OUTLOOK_PROVIDER }, select: { scope: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { taskCalendar: true } }),
    prisma.task.findFirst({
      where: { OR: [{ calendarUserId: userId }, myCalendarTasksWhere(scope)], calendarError: { not: null } },
      select: { calendarError: true },
    }),
  ]);
  const sync = user?.taskCalendar === true;
  return NextResponse.json({
    mode: ws.mode,
    google: { account: Boolean(google), gmail: hasFeatureScopes(google?.scope, "gmail"), calendar: hasFeatureScopes(google?.scope, "calendar") },
    outlook: {
      configured: isOutlookConfigured(),
      account: Boolean(outlook),
      mail: hasOutlookScope(outlook?.scope, "mail"),
      calendar: hasOutlookScope(outlook?.scope, "calendar"),
    },
    taskCalendar: { enabled: sync, error: sync ? failing?.calendarError ?? null : null },
  });
}

async function revokeGoogle(token: string) {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token }),
  }).catch(() => null);
}

export async function DELETE(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const userId = session.user.id;
  const provider = req.nextUrl.searchParams.get("provider");
  if (provider !== "google" && provider !== "outlook") {
    return NextResponse.json({ error: "invalid_provider", message: "Choose Google or Outlook." }, { status: 400 });
  }
  if (provider === "google") {
    const accounts = await prisma.account.findMany({ where: { userId, provider: "google" }, select: { refresh_token: true, access_token: true } });
    for (const a of accounts) {
      const token = a.refresh_token ?? a.access_token;
      if (token) await revokeGoogle(token);
    }
    await prisma.account.updateMany({
      where: { userId, provider: "google" },
      data: { scope: BASE_GOOGLE_SCOPES.join(" "), access_token: null, refresh_token: null, expires_at: null },
    });
  } else {
    await prisma.account.updateMany({
      where: { userId, provider: OUTLOOK_PROVIDER },
      data: { scope: "", access_token: null, refresh_token: null, expires_at: null },
    });
  }
  return NextResponse.json({ disconnected: provider });
}
