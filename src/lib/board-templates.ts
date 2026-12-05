// src/lib/board-templates.ts
//
// Miro-style building blocks for Vyris whiteboards (ADR 0003 increment 4):
// sticky notes and starter templates, as Excalidraw element "skeletons"
// (plain data passed to convertToExcalidrawElements). Pure and testable.

export const STICKY_COLORS = {
  yellow: "#ffec99",
  green: "#b2f2bb",
  pink: "#ffc9c9",
  blue: "#a5d8ff",
  orange: "#ffd8a8",
  purple: "#d0bfff",
} as const;
export type StickyColor = keyof typeof STICKY_COLORS;

export const STICKY_SIZE = 180;
const GAP = 24;

export type Skeleton = Record<string, unknown> & { type: string; x?: number; y?: number; id?: string };

let seq = 0;
/** Unique ids for one insertion (Excalidraw regenerates nothing when ids are given; frames need them). */
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** A sticky note: a solid, rounded square; double-click it on the board to write. */
export function sticky(x: number, y: number, color: StickyColor = "yellow", text = "", id = uid("sticky")): Skeleton {
  const bg = STICKY_COLORS[color];
  return {
    type: "rectangle",
    id,
    x,
    y,
    width: STICKY_SIZE,
    height: STICKY_SIZE,
    backgroundColor: bg,
    strokeColor: bg,
    fillStyle: "solid",
    roughness: 0,
    strokeWidth: 1,
    roundness: { type: 3 },
    customData: { vyris: "sticky" },
    ...(text ? { label: { text, fontSize: 20, textAlign: "center", verticalAlign: "middle" } } : {}),
  };
}

/** A named frame around children, with padding. */
function frame(name: string, x: number, y: number, w: number, h: number, children: string[]): Skeleton {
  return { type: "frame", id: uid("frame"), name, x, y, width: w, height: h, children };
}

/** A column (frame) of empty stickies, used by Retro and Kanban. */
function column(name: string, x: number, y: number, color: StickyColor, count: number): Skeleton[] {
  const notes = Array.from({ length: count }, (_, i) => sticky(x + GAP, y + GAP + i * (STICKY_SIZE + GAP), color));
  const h = GAP + count * (STICKY_SIZE + GAP);
  return [...notes, frame(name, x, y, STICKY_SIZE + GAP * 2, h, notes.map((n) => n.id!))];
}

export type TemplateId = "brainstorm" | "retro" | "kanban" | "mindmap" | "swot" | "week" | "timeline" | "journey";
export const TEMPLATES: { id: TemplateId; label: string }[] = [
  { id: "brainstorm", label: "Brainstorm" },
  { id: "retro", label: "Retro" },
  { id: "kanban", label: "Kanban" },
  { id: "mindmap", label: "Mind map" },
  { id: "swot", label: "SWOT" },
  { id: "week", label: "Weekly plan" },
  { id: "timeline", label: "Timeline" },
  { id: "journey", label: "User journey" },
];

/** Elements for a template, laid out from (x, y) = its top-left corner. */
export function template(id: TemplateId, x = 0, y = 0): Skeleton[] {
  const step = STICKY_SIZE + GAP;
  if (id === "brainstorm") {
    const topic = sticky(x + step, y + step, "pink", "Topic");
    const around: Skeleton[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (!(r === 1 && c === 1)) around.push(sticky(x + c * step, y + r * step, "yellow"));
    const all = [topic, ...around];
    return [...all, frame("Brainstorm", x - GAP, y - GAP, 3 * step + GAP, 3 * step + GAP, all.map((n) => n.id!))];
  }
  if (id === "retro") {
    const w = STICKY_SIZE + GAP * 2 + GAP;
    return [...column("Went well", x, y, "green", 2), ...column("To improve", x + w, y, "pink", 2), ...column("Actions", x + 2 * w, y, "blue", 2)];
  }
  if (id === "kanban") {
    const w = STICKY_SIZE + GAP * 2 + GAP;
    return [...column("To do", x, y, "yellow", 2), ...column("Doing", x + w, y, "blue", 1), ...column("Done", x + 2 * w, y, "green", 1)];
  }
  const colW = STICKY_SIZE + GAP * 2 + GAP;
  if (id === "swot") {
    return [
      ...column("Strengths", x, y, "green", 2),
      ...column("Weaknesses", x + colW, y, "pink", 2),
      ...column("Opportunities", x, y + 2 * (STICKY_SIZE + GAP) + GAP * 3, "blue", 2),
      ...column("Threats", x + colW, y + 2 * (STICKY_SIZE + GAP) + GAP * 3, "orange", 2),
    ];
  }
  if (id === "week") {
    const days: [string, StickyColor][] = [["Monday", "yellow"], ["Tuesday", "green"], ["Wednesday", "blue"], ["Thursday", "purple"], ["Friday", "orange"]];
    return days.flatMap(([d, c], i) => column(d, x + i * colW, y, c, 2));
  }
  if (id === "journey") {
    const stages: [string, StickyColor][] = [["Discover", "blue"], ["Sign up", "green"], ["First use", "yellow"], ["Habit", "orange"], ["Recommend", "purple"]];
    return stages.flatMap(([d, c], i) => column(d, x + i * colW, y, c, 1));
  }
  if (id === "timeline") {
    const n = 5;
    const step = STICKY_SIZE + GAP * 2;
    const line: Skeleton = { type: "arrow", x, y: y + STICKY_SIZE + GAP * 2, width: n * step, height: 0, points: [[0, 0], [n * step, 0]], strokeWidth: 2, roughness: 0 };
    const notes = Array.from({ length: n }, (_, i) => sticky(x + i * step, y, (["blue", "green", "yellow", "orange", "purple"] as StickyColor[])[i], `Step ${i + 1}`));
    return [line, ...notes, frame("Timeline", x - GAP, y - GAP, n * step + GAP, STICKY_SIZE + GAP * 4, notes.map((s) => s.id!))];
  }
  // Mind map: a central idea with four branches joined by arrows.
  const centre: Skeleton = {
    type: "ellipse",
    id: uid("idea"),
    x: x + 260,
    y: y + 180,
    width: 220,
    height: 120,
    backgroundColor: STICKY_COLORS.pink,
    fillStyle: "solid",
    roughness: 0,
    label: { text: "Main idea", fontSize: 22 },
  };
  const spots = [
    [x, y],
    [x + 560, y],
    [x, y + 380],
    [x + 560, y + 380],
  ];
  const branches = spots.map(([bx, by], i) => sticky(bx, by, (["yellow", "green", "blue", "yellow"] as StickyColor[])[i], `Branch ${i + 1}`));
  const arrows: Skeleton[] = branches.map((b) => ({
    type: "arrow",
    x: x + 370,
    y: y + 240,
    start: { id: centre.id },
    end: { id: b.id },
    roughness: 0,
  }));
  return [centre, ...branches, ...arrows];
}

/** Most stickies one assistant proposal may add. */
export const MAX_AI_STICKIES = 20;

/**
 * A named group of stickies in a frame, 4 per row, from (x, y): what the assistant
 * adds ("Ideas", "Clusters: pricing"). Colours outside the palette become yellow.
 */
export function stickyGroup(name: string, x: number, y: number, items: { text: string; color?: string }[]): Skeleton[] {
  const step = STICKY_SIZE + GAP;
  const notes = items.slice(0, MAX_AI_STICKIES).map((it, i) => {
    const color = (it.color && it.color in STICKY_COLORS ? it.color : "yellow") as StickyColor;
    return sticky(x + GAP + (i % 4) * step, y + GAP + Math.floor(i / 4) * step, color, it.text);
  });
  const cols = Math.min(4, Math.max(1, notes.length));
  const rows = Math.max(1, Math.ceil(notes.length / 4));
  return [...notes, frame(name, x, y, cols * step + GAP, rows * step + GAP, notes.map((n) => n.id!))];
}

/** Where to put new content: to the right of everything on the board (or at 0,0 when empty). */
export function rightOfContent(elements: readonly unknown[]): { x: number; y: number } {
  let right = -Infinity;
  let top = Infinity;
  for (const e of elements) {
    const el = e as { x?: unknown; y?: unknown; width?: unknown; isDeleted?: unknown } | null;
    if (!el || el.isDeleted || typeof el.x !== "number" || typeof el.y !== "number") continue;
    right = Math.max(right, el.x + (typeof el.width === "number" ? el.width : 0));
    top = Math.min(top, el.y);
  }
  return Number.isFinite(right) ? { x: Math.round(right + 120), y: Math.round(top) } : { x: 0, y: 0 };
}

/** Title for a task made from a sticky's text: one line, trimmed, at most 200 characters. */
export function taskTitleFromText(text: string): string | null {
  const t = text.replace(/\s+/g, " ").trim().slice(0, 200);
  return t || null;
}
