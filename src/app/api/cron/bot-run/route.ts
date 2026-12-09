import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { executeRun } from "@/lib/bots-runner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * POST /api/cron/bot-run?runId= — runs one queued scheduled-bot run in its own
 * function call. Called only by the hourly job (same CRON_SECRET). A run can be
 * taken once, so a repeated call does nothing.
 */
export async function POST(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!sameSecret(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const runId = req.nextUrl.searchParams.get("runId") ?? "";
  if (!runId || runId.length > 64) return NextResponse.json({ error: "invalid_run" }, { status: 400 });
  return NextResponse.json(await executeRun(runId));
}
