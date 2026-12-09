import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { recordVisit } from "@/lib/investor-metrics-server";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  try {
    await recordVisit(session.user.id);
  } catch (err) {
    console.error("Recording visit failed:", err);
  }
  return NextResponse.json({ ok: true });
}
