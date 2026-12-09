export type FeedEvent = {
  id: string;
  verb: string;
  targetKind: "TASK" | "PROJECT" | "FILE" | "COMMENT" | "DOC";
  targetId: string;
  projectId: string | null;
  summary: string;
  createdAt: string | Date;
  actor: { id: string; name: string | null } | null;
  project: { id: string; title: string } | null;
};

const KIND_WORD: Record<FeedEvent["targetKind"], string> = { TASK: "task", PROJECT: "project", FILE: "file", COMMENT: "comment", DOC: "doc" };
const QUOTED: Record<string, string> = {
  created: "created",
  completed: "completed",
  reopened: "reopened",
  shared: "shared",
  uploaded: "uploaded",
  deleted: "deleted",
  edited: "edited",
};
const PHRASE: Record<string, string> = { status: "updated", assigned: "assigned", commented: "commented on" };

export function actorName(e: Pick<FeedEvent, "actor">): string {
  return e.actor?.name?.trim() || "Someone";
}

export function initials(name: string | null | undefined): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function eventSentence(e: Pick<FeedEvent, "verb" | "targetKind" | "summary" | "actor">): string {
  const who = actorName(e);
  if (QUOTED[e.verb]) {
    const kind = e.targetKind === "TASK" || e.verb === "edited" ? "" : `${KIND_WORD[e.targetKind]} `;
    return `${who} ${QUOTED[e.verb]} ${kind}'${e.summary}'`;
  }
  if (e.verb === "commented") return `${who} commented: "${e.summary}"`;
  return `${who} ${PHRASE[e.verb] ?? e.verb} ${e.summary}`.trim();
}

export function eventHref(e: Pick<FeedEvent, "verb" | "targetKind" | "targetId" | "projectId">): string | null {
  const projectHref = e.projectId ? `/projects#project-${e.projectId}` : null;
  if (e.verb === "deleted") return e.targetKind === "TASK" || e.targetKind === "FILE" ? projectHref : null;
  switch (e.targetKind) {
    case "TASK":
      return `/tasks?task=${encodeURIComponent(e.targetId)}`;
    case "PROJECT":
      return `/projects#project-${e.targetId}`;
    case "DOC":
      return `/docs/${encodeURIComponent(e.targetId)}`;
    case "FILE":
      return "/documents";
    default:
      return projectHref;
  }
}

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(date: Date, now: Date = new Date()): string {
  if (dayKey(date) === dayKey(now)) return "Today";
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey(date) === dayKey(y)) return "Yesterday";
  return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

export function groupByDay<T extends { createdAt: string | Date }>(events: T[], now: Date = new Date()) {
  const groups: { label: string; events: T[] }[] = [];
  for (const e of events) {
    const label = dayLabel(new Date(e.createdAt), now);
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.events.push(e);
    else groups.push({ label, events: [e] });
  }
  return groups;
}

export function relativeTime(date: Date, now: Date = new Date()): string {
  const s = Math.max(0, Math.round((now.getTime() - date.getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function feedLimit(raw: string | null): number {
  const n = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return 30;
  return Math.min(n, 100);
}
