import { prisma } from "@/lib/prisma";
import { ownedFilter, type Scope } from "@/lib/ai/scope";
import { sortCommitments, toBriefCommitment } from "@/lib/commitments";
import type { BriefCommitment } from "@/lib/morning-brief";

const MAX_IN_BRIEF = 12;

export async function loadOpenCommitments(scope: Scope, now: Date, timeZone = "UTC"): Promise<BriefCommitment[]> {
  try {
    const rows = await prisma.commitment.findMany({
      where: { ...ownedFilter(scope), status: "OPEN" },
      select: { text: true, counterpart: true, direction: true, dueDate: true },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
      take: 100,
    });
    return sortCommitments(rows)
      .slice(0, MAX_IN_BRIEF)
      .map((r) => toBriefCommitment(r, now, timeZone));
  } catch (err) {
    console.error("Loading commitments failed:", err);
    return [];
  }
}
