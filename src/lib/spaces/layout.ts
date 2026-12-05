// src/lib/spaces/layout.ts
//
// Where each card sits in a project's 3D space (ADR 0002). Saved positions
// win; anything without one is placed in a default layout: task columns by
// status (To do, In progress, Blocked, Done), then a Files column and a Docs
// column on the right (each only when it has cards).
// Pure and client-safe; the API validates input with the same helpers.

export type SpaceKind = "TASK" | "FILE" | "DOC";
export type TaskStatus = "TODO" | "IN_PROGRESS" | "BLOCKED" | "DONE";

export const STATUS_ORDER: TaskStatus[] = ["TODO", "IN_PROGRESS", "BLOCKED", "DONE"];
export const STATUS_LABELS: Record<TaskStatus, string> = {
  TODO: "To do",
  IN_PROGRESS: "In progress",
  BLOCKED: "Blocked",
  DONE: "Done",
};

/** Space bounds in world units; positions outside are clamped. */
export const SPACE_LIMIT = 60;
const COL_GAP = 3.4;
const ROW_GAP = 1.5;

export interface PlacedCard {
  key: string; // `${kind}:${refId}`
  kind: SpaceKind;
  refId: string;
  x: number;
  y: number;
  /** true when the position came from the default layout, not a saved move. */
  auto: boolean;
}

export const cardKey = (kind: SpaceKind, refId: string) => `${kind}:${refId}`;

/** A finite number inside the space, or null. */
export function cleanCoord(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return Math.max(-SPACE_LIMIT, Math.min(SPACE_LIMIT, Math.round(v * 100) / 100));
}

export function layoutSpace(
  tasks: { id: string; status: TaskStatus }[],
  files: { id: string }[],
  saved: { kind: SpaceKind; refId: string; x: number; y: number }[],
  docs: { id: string }[] = []
): PlacedCard[] {
  const pos = new Map(saved.map((s) => [cardKey(s.kind, s.refId), s]));
  const fileCol = files.length > 0 ? 1 : 0;
  const columns = STATUS_ORDER.length + fileCol + (docs.length > 0 ? 1 : 0);
  const left = -((columns - 1) * COL_GAP) / 2;
  const out: PlacedCard[] = [];
  const place = (kind: SpaceKind, refId: string, col: number, row: number) => {
    const key = cardKey(kind, refId);
    const s = pos.get(key);
    out.push(
      s
        ? { key, kind, refId, x: s.x, y: s.y, auto: false }
        : { key, kind, refId, x: left + col * COL_GAP, y: row * ROW_GAP, auto: true }
    );
  };
  STATUS_ORDER.forEach((status, col) => {
    tasks.filter((t) => t.status === status).forEach((t, row) => place("TASK", t.id, col, row));
  });
  files.forEach((f, row) => place("FILE", f.id, STATUS_ORDER.length, row));
  docs.forEach((d, row) => place("DOC", d.id, STATUS_ORDER.length + fileCol, row));
  return out;
}

/** Column header positions for the default layout (labels on the floor). */
export function columnHeaders(hasFiles: boolean, hasDocs = false): { label: string; x: number }[] {
  const labels = [...STATUS_ORDER.map((s) => STATUS_LABELS[s]), ...(hasFiles ? ["Files"] : []), ...(hasDocs ? ["Docs"] : [])];
  const left = -((labels.length - 1) * COL_GAP) / 2;
  return labels.map((label, i) => ({ label, x: left + i * COL_GAP }));
}
