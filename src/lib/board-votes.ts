// src/lib/board-votes.ts
//
// Dot voting on whiteboards: a small "● N" text badge grouped with the voted
// shape, so it moves with it. Pure helpers; the editor turns new badge
// skeletons into elements.

export type VEl = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version: number;
  versionNonce?: number;
  isDeleted?: boolean;
  groupIds?: readonly string[];
  frameId?: string | null;
  text?: string;
  originalText?: string;
  customData?: Record<string, unknown>;
};

const VOTABLE = new Set(["rectangle", "ellipse", "diamond"]);
export const isBadge = (e: VEl) => e.customData?.vyris === "votes";
export const votable = (e: VEl) => !e.isDeleted && !isBadge(e) && VOTABLE.has(e.type);
export const voteText = (n: number) => `● ${n}`;

/** A changed copy Excalidraw will accept as newer. */
export function bump<T extends VEl>(e: T, patch: Partial<VEl>): T {
  return { ...e, ...patch, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() } as T;
}

/** Live vote count per voted shape id. */
export function voteCounts(els: readonly VEl[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of els) if (!e.isDeleted && isBadge(e)) m.set(String(e.customData?.for), Number(e.customData?.count) || 0);
  return m;
}

/**
 * One vote on each selected shape. Returns the full element list with existing
 * badges and newly grouped shapes updated, plus skeletons for badges to create.
 */
export function addVotes(els: readonly VEl[], selected: Record<string, boolean>) {
  const out = [...els];
  const create: Record<string, unknown>[] = [];
  out.forEach((t, i) => {
    if (!selected[t.id] || !votable(t)) return;
    const bi = out.findIndex((b) => !b.isDeleted && isBadge(b) && b.customData?.for === t.id);
    if (bi >= 0) {
      const n = (Number(out[bi].customData?.count) || 0) + 1;
      out[bi] = bump(out[bi], { text: voteText(n), originalText: voteText(n), customData: { ...out[bi].customData, count: n } });
      return;
    }
    const group = `votes-${t.id}`;
    const groupIds = [group, ...(t.groupIds ?? []).filter((g) => g !== group)];
    out[i] = bump(t, { groupIds });
    create.push({
      type: "text",
      x: t.x + t.width - 44,
      y: t.y + 6,
      text: voteText(1),
      fontSize: 16,
      strokeColor: "#1e1a15",
      groupIds,
      frameId: t.frameId ?? null,
      customData: { vyris: "votes", for: t.id, count: 1 },
    });
  });
  return { elements: out, create };
}

/** Remove every vote badge (marked deleted so undo still works). */
export function clearVotes(els: readonly VEl[]): VEl[] {
  return els.map((e) => (!e.isDeleted && isBadge(e) ? bump(e, { isDeleted: true }) : e));
}
