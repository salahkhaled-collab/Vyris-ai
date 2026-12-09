import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendMorningPushes } from "@/lib/push-server";
import { queueDueBots } from "@/lib/bots-runner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!sameSecret(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const [r, bots] = await Promise.all([
    sendMorningPushes(now, Date.now() + 50_000).catch((err: unknown) => {
      console.error("[cron] notifications failed:", err);
      return { users: 0, sent: 0, notReached: 0 };
    }),
    queueDueBots(now)
      .then(async ({ due, queued }) => {
        const origin = req.nextUrl.origin;
        const results = await Promise.allSettled(
          queued.map((runId) =>
            fetch(`${origin}/api/cron/bot-run?runId=${encodeURIComponent(runId)}`, {
              method: "POST",
              headers: { authorization: `Bearer ${secret}` },
              signal: AbortSignal.timeout(55_000),
            })
          )
        );
        const started = results.filter((r) => r.status === "fulfilled" && r.value.ok).length;
        return { due, queued: queued.length, started };
      })
      .catch((err: unknown) => {
        console.error("[cron] scheduled bots failed:", err);
        return { due: 0, queued: 0, started: 0 };
      }),
  ]);
  console.log(`[cron] bots ${now.toISOString()}: ${bots.queued} queued of ${bots.due} due, ${bots.started} finished in time`);
  console.log(`[cron] notifications ${now.toISOString()}: ${r.sent} sent to ${r.users} user(s), ${r.notReached} not reached`);
  return NextResponse.json({ ...r, bots });
}
