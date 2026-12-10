export const SEARCH_MIN = 2;
export const SEARCH_MAX = 100;
export const SEARCH_TAKE = 5;

export const SEARCH_GROUPS = ["Projects", "Tasks", "Docs", "Whiteboards", "Contacts", "Decisions", "Assignments"] as const;
export type SearchGroup = (typeof SEARCH_GROUPS)[number];

export interface SearchHit {
  id: string;
  title: string;
  href: string;
  group: SearchGroup;
  sub?: string | null;
}

export function normalizeSearchQuery(raw: string | null | undefined): string | null {
  const q = (raw ?? "").trim().replace(/\s+/g, " ").slice(0, SEARCH_MAX).trim();
  return q.length >= SEARCH_MIN ? q : null;
}

export function groupHits(hits: SearchHit[]): { group: SearchGroup; hits: SearchHit[] }[] {
  return SEARCH_GROUPS.map((group) => ({ group, hits: hits.filter((h) => h.group === group).slice(0, SEARCH_TAKE) })).filter(
    (g) => g.hits.length > 0
  );
}
