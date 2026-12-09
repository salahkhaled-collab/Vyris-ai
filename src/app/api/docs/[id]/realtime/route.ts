import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { docAccessWhere } from "@/lib/docs";
import { notFound, requireScope } from "@/lib/docs-server";
import { presenceColor, realtimeConfig } from "@/lib/realtime-config";
import { signRealtimeToken } from "@/lib/realtime-token";

export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const doc = await prisma.doc.findFirst({ where: { id: params.id, ...docAccessWhere(scope) }, select: { id: true, kind: true } });
  if (!doc) return notFound();
  const cfg = realtimeConfig({ REALTIME_SECRET: process.env.REALTIME_SECRET, NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL });
  if (!cfg || doc.kind === "BOARD") return NextResponse.json({ enabled: false });
  const session = await getServerSession(authOptions);
  const name = (session?.user?.name?.trim() || "Someone").slice(0, 80);
  return NextResponse.json({
    enabled: true,
    url: cfg.url,
    token: signRealtimeToken({ u: scope.userId, n: name, d: doc.id }, cfg.secret),
    user: { id: scope.userId, name, color: presenceColor(scope.userId) },
  });
}
