import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendMorningPushes } from "@/lib/push-server";
import { executeRun, queueDueBots } from "@/lib/bots-runner";
import { seedPendingUsers } from "@/lib/bots-rules-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function runInBatches(ids: string[], size: number, run: (id: string) => Promise<{ status: string }>): Promise<number> {
  let done = 0;
  for (let i = 0; i < ids.length; i += size) {
    const results = await Promise.allSettled(ids.slice(i, i + size).map(run));
    done += results.filter((r) => r.status === "fulfilled").length;
  }
  return done;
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
    seedPendingUsers()
      .catch((err: unknown) => {
        console.error("[cron] bot setup failed:", err);
        return 0;
      })
      .then(async (seeded) => {
        const { due, queued, ruleRuns } = await queueDueBots(now);
        const origin = req.nextUrl.origin;
        const [results, ruleDone] = await Promise.all([
          Promise.allSettled(
            queued.map((runId) =>
              fetch(`${origin}/api/cron/bot-run?runId=${encodeURIComponent(runId)}`, {
                method: "POST",
                headers: { authorization: `Bearer ${secret}` },
                signal: AbortSignal.timeout(55_000),
              })
            )
          ),
          runInBatches(ruleRuns, 8, executeRun),
        ]);
        const started = results.filter((r) => r.status === "fulfilled" && r.value.ok).length;
        return { due, queued: queued.length + ruleRuns.length, started: started + ruleDone, seeded };
      })
      .catch((err: unknown) => {
        console.error("[cron] scheduled bots failed:", err);
        return { due: 0, queued: 0, started: 0, seeded: 0 };
      }),
  ]);
  console.log(`[cron] bots ${now.toISOString()}: ${bots.queued} queued of ${bots.due} due, ${bots.started} finished in time, ${bots.seeded} user(s) set up`);
  console.log(`[cron] notifications ${now.toISOString()}: ${r.sent} sent to ${r.users} user(s), ${r.notReached} not reached`);
  return NextResponse.json({ ...r, bots });
}
