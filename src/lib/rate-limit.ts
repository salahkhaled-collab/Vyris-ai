import { prisma } from "@/lib/prisma";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function windowOpen(windowStart: Date, windowMs: number, now: Date): boolean {
  return now.getTime() - windowStart.getTime() < windowMs;
}

export async function consume(key: string, limit: number, windowMs: number): Promise<boolean> {
  const now = new Date();
  if (Math.random() < 0.02) {
    await prisma.rateLimit
      .deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - DAY) } } })
      .catch(() => {});
  }
  const row = await prisma.rateLimit.upsert({
    where: { key },
    create: { key, count: 1, windowStart: now },
    update: { count: { increment: 1 } },
  });
  if (!windowOpen(row.windowStart, windowMs, now)) {
    await prisma.rateLimit.update({ where: { key }, data: { count: 1, windowStart: now } });
    return true;
  }
  return row.count <= limit;
}

export async function isLimited(key: string, limit: number, windowMs: number): Promise<boolean> {
  const row = await prisma.rateLimit.findUnique({ where: { key } });
  if (!row) return false;
  return windowOpen(row.windowStart, windowMs, new Date()) && row.count >= limit;
}

export async function resetLimit(key: string): Promise<void> {
  await prisma.rateLimit.deleteMany({ where: { key } });
}

export function clientIp(headers: Headers): string {
  return headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "unknown";
}

