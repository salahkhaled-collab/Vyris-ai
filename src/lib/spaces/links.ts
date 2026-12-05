// src/lib/spaces/links.ts
// Connections between cards in a project space (ADR 0002 phase 2). Pure helpers.
import type { SpaceKind } from "./layout";

const KINDS: SpaceKind[] = ["TASK", "FILE", "DOC"];

/** "TASK:abc" -> { kind: "TASK", refId: "abc" }; anything else -> null. */
export function parseCardKey(key: unknown): { kind: SpaceKind; refId: string } | null {
  if (typeof key !== "string" || key.length > 80) return null;
  const i = key.indexOf(":");
  const kind = key.slice(0, i) as SpaceKind;
  const refId = key.slice(i + 1);
  if (i < 1 || !KINDS.includes(kind) || !refId || refId.length > 64) return null;
  return { kind, refId };
}

/** A line has no direction: store its ends sorted. Null for a card linked to itself or a bad key. */
export function linkEnds(a: unknown, b: unknown): [string, string] | null {
  if (!parseCardKey(a) || !parseCardKey(b) || a === b) return null;
  return (a as string) < (b as string) ? [a as string, b as string] : [b as string, a as string];
}

/** Prisma `where` for every link touching any of these card keys (used when the item is deleted). */
export function linksTouching(keys: string[]) {
  return { OR: [{ fromKey: { in: keys } }, { toKey: { in: keys } }] };
}

/** Only links whose both ends the viewer can see (a hidden item must not be revealed by a line). */
export function visibleLinks<T extends { fromKey: string; toKey: string }>(links: T[], visibleKeys: Set<string>): T[] {
  return links.filter((l) => visibleKeys.has(l.fromKey) && visibleKeys.has(l.toKey));
}

/** The keys a card is connected to. */
export function neighbours(links: { fromKey: string; toKey: string }[], key: string): string[] {
  return links.flatMap((l) => (l.fromKey === key ? [l.toKey] : l.toKey === key ? [l.fromKey] : []));
}

/** Map card positions into a w×h minimap box (with padding); returns a projector. */
export function minimapProjector(points: { x: number; y: number }[], w: number, h: number, pad = 8) {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const minX = xs.length ? Math.min(...xs) : 0, maxX = xs.length ? Math.max(...xs) : 1;
  const minY = ys.length ? Math.min(...ys) : 0, maxY = ys.length ? Math.max(...ys) : 1;
  const s = Math.min((w - pad * 2) / Math.max(maxX - minX, 1), (h - pad * 2) / Math.max(maxY - minY, 1));
  const ox = (w - (maxX - minX) * s) / 2;
  const oy = (h - (maxY - minY) * s) / 2;
  return (p: { x: number; y: number }) => ({ x: ox + (p.x - minX) * s, y: oy + (p.y - minY) * s });
}
