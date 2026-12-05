import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { docAccessWhere } from "@/lib/docs";
import { notFound, requireScope } from "@/lib/docs-server";
import { presenceColor, realtimeConfig } from "@/lib/realtime-config";
import { signRealtimeToken } from "@/lib/realtime-token";

/** A 10-minute pass for live co-editing on this doc, or { enabled: false } when the realtime server isn't configured. */
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireScope();
  if ("res" in auth) return auth.res;
  const { scope } = auth;
  const doc = await prisma.doc.findFirst({ where: { id: params.id, ...docAccessWhere(scope) }, select: { id: true, kind: true } });
  if (!doc) return notFound();
  const cfg = realtimeConfig({ REALTIME_SECRET: process.env.REALTIME_SECRET, NEXT_PUBLIC_REALTIME_URL: process.env.NEXT_PUBLIC_REALTIME_URL });
  // Whiteboards are single-editor for now: the live server only understands rich-text docs.
  if (!cfg || doc.kind === "BOARD") return NextResponse.json({ enabled: false });
  const session = await getServerSession(authOptions);
  // Name only: co-editors must not see an email address in the presence row.
  const name = (session?.user?.name?.trim() || "Someone").slice(0, 80);
  return NextResponse.json({
    enabled: true,
    url: cfg.url,
    token: signRealtimeToken({ u: scope.userId, n: name, d: doc.id }, cfg.secret),
    user: { id: scope.userId, name, color: presenceColor(scope.userId) },
  });
}
