import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { sendMorningPushes } from "@/lib/push-server";
import { executeRun, queueDueBots, releaseQueuedRuns } from "@/lib/bots-runner";
import { seedPendingUsers } from "@/lib/bots-rules-server";
import { scanDueUsers } from "@/lib/email-tasks-server";
import { prisma } from "@/lib/prisma";
import { withDbRetry } from "@/lib/notify";
import { syncDueTaskCalendars } from "@/lib/task-calendar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const RULE_BATCH = 8;
const START_RULE_BATCHES_UNTIL_MS = 25_000;
const START_EMAIL_SCANS_UNTIL_MS = 20_000;
const START_TASK_CALENDARS_UNTIL_MS = 25_000;

async function runInBatches(ids: string[], size: number, deadline: number, run: (id: string) => Promise<{ status: string }>): Promise<number> {
  let done = 0;
  let i = 0;
  for (; i < ids.length && Date.now() < deadline; i += size) {
    const results = await Promise.allSettled(ids.slice(i, i + size).map(run));
    done += results.filter((r) => r.status === "fulfilled").length;
  }
  if (i < ids.length) await releaseQueuedRuns(ids.slice(i)).catch((err) => console.error("[cron] releasing bot runs failed:", err));
  return done;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  if (!sameSecret(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const now = new Date();
  const startedAt = Date.now();
  if (!(await withDbRetry("cron", () => prisma.$queryRaw`SELECT 1`).then(() => true, () => false))) {
    return NextResponse.json({ error: "database_unreachable" }, { status: 503 });
  }
  const [r, bots, mail, taskCalendars] = await Promise.all([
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
          runInBatches(ruleRuns, RULE_BATCH, startedAt + START_RULE_BATCHES_UNTIL_MS, executeRun),
        ]);
        const started = results.filter((r) => r.status === "fulfilled" && r.value.ok).length;
        return { due, queued: queued.length + ruleRuns.length, started: started + ruleDone, seeded };
      })
      .catch((err: unknown) => {
        console.error("[cron] scheduled bots failed:", err);
        return { due: 0, queued: 0, started: 0, seeded: 0 };
      }),
    scanDueUsers(now, startedAt + START_EMAIL_SCANS_UNTIL_MS).catch((err: unknown) => {
      console.error("[cron] email review scan failed:", err);
      return { due: 0, scanned: 0 };
    }),
    syncDueTaskCalendars(startedAt + START_TASK_CALENDARS_UNTIL_MS).catch((err: unknown) => {
      console.error("[cron] task calendar sync failed:", err);
      return { users: 0, synced: 0 };
    }),
  ]);
  console.log(`[cron] bots ${now.toISOString()}: ${bots.queued} queued of ${bots.due} due, ${bots.started} finished in time, ${bots.seeded} user(s) set up`);
  console.log(`[cron] notifications ${now.toISOString()}: ${r.sent} sent to ${r.users} user(s), ${r.notReached} not reached`);
  console.log(`[cron] email review ${now.toISOString()}: ${mail.scanned} of ${mail.due} mailbox(es) checked`);
  console.log(`[cron] task calendars ${now.toISOString()}: ${taskCalendars.synced} of ${taskCalendars.users} user(s) synced`);
  return NextResponse.json({ ...r, bots, mail, taskCalendars });
}
