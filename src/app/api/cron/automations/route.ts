import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { runScheduled } from "@/lib/automation/engine";
import { captureDailySnapshots } from "@/lib/risk-signals-server";
import { prisma } from "@/lib/prisma";
import { notifyDueTasks, withDbRetry } from "@/lib/notify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("[cron] CRON_SECRET is not set; refusing to run automations.");
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const header = req.headers.get("authorization") ?? "";
  if (!sameSecret(header, `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const started = Date.now();
  if (!(await withDbRetry("cron", () => prisma.$queryRaw`SELECT 1`).then(() => true, () => false))) {
    return NextResponse.json({ error: "database_unreachable" }, { status: 503 });
  }
  const [result, due] = await Promise.all([
    runScheduled(new Date()),
    notifyDueTasks(new Date(), started + 40_000).catch((err: unknown) => {
      console.error("[cron] due-task notifications failed:", err);
      return { users: 0, sent: 0 };
    }),
  ]);
  console.log(`[cron] automations: ${result.rules} rule(s), ${result.failed} failed, ${result.notReached} not reached`);
  console.log(`[cron] due-task notifications: ${due.sent} of ${due.users}`);
  const snapshots = await captureDailySnapshots(new Date(), started + 55_000).catch((err: unknown) => {
    console.error("[cron] snapshots failed:", err);
    return { users: 0, saved: 0 };
  });
  console.log(`[cron] snapshots: ${snapshots.saved} of ${snapshots.users} user(s)`);
  return NextResponse.json({ ...result, snapshots, due });
}
