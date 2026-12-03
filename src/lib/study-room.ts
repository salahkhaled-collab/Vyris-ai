// src/lib/study-room.ts
//
// Layout for the 3D study room: one desk per course (plus "Other" for
// assignments without a course), each open assignment a book on its desk,
// coloured by when it's due. Pure and client-safe; the 3D scene only draws it.

import { dueGroup, type DueGroup } from "@/lib/study";

/** Book colours by due group. Brass and signal are the app's own colours. */
export const BOOK_COLORS: Record<Exclude<DueGroup, "done">, string> = {
  overdue: "#b42318",
  today: "#6e2f3a",
  week: "#2f7d54",
  later: "#9c8f7d",
};

export const MAX_BOOKS_PER_DESK = 8;
const DESKS_PER_ROW = 3;
const DESK_GAP_X = 3.2;
const DESK_GAP_Z = 3;

export interface RoomBook {
  id: string;
  title: string;
  dueAt: string;
  group: Exclude<DueGroup, "done">;
  color: string;
  /** Height of the book's centre above the desk top. */
  y: number;
}

export interface RoomDesk {
  id: string;
  label: string;
  x: number;
  z: number;
  books: RoomBook[];
  /** Open assignments that didn't fit on the desk. */
  hidden: number;
}

const BOOK_HEIGHT = 0.12;

/**
 * Desks in rows of 3, centred on x = 0, starting at z = 0 and going back.
 * Books are stacked soonest-due on top, so the most urgent is the easiest to click.
 */
export function roomLayout(
  courses: { id: string; name: string; code: string | null }[],
  assignments: { id: string; title: string; dueAt: string; doneAt?: string | null; courseId: string | null }[],
  now: Date,
  tz: string
): RoomDesk[] {
  const known = new Set(courses.map((c) => c.id));
  const open = assignments
    .filter((a) => !a.doneAt)
    .sort((a, b) => new Date(b.dueAt).getTime() - new Date(a.dueAt).getTime()); // latest at the bottom
  const desks: { id: string; label: string; items: typeof open }[] = courses.map((c) => ({
    id: c.id,
    label: c.code || c.name,
    items: open.filter((a) => a.courseId === c.id),
  }));
  const other = open.filter((a) => !a.courseId || !known.has(a.courseId));
  if (other.length > 0) desks.push({ id: "other", label: "Other", items: other });

  return desks.map((d, i) => {
    const row = Math.floor(i / DESKS_PER_ROW);
    const inRow = Math.min(DESKS_PER_ROW, desks.length - row * DESKS_PER_ROW);
    const col = i % DESKS_PER_ROW;
    const shown = d.items.slice(-MAX_BOOKS_PER_DESK); // keep the most urgent (top of the stack)
    return {
      id: d.id,
      label: d.label,
      x: (col - (inRow - 1) / 2) * DESK_GAP_X,
      z: row === 0 ? 0 : -row * DESK_GAP_Z,
      hidden: d.items.length - shown.length,
      books: shown.map((a, k) => {
        const group = dueGroup(a, now, tz) as Exclude<DueGroup, "done">;
        return { id: a.id, title: a.title, dueAt: a.dueAt, group, color: BOOK_COLORS[group], y: BOOK_HEIGHT / 2 + k * BOOK_HEIGHT };
      }),
    };
  });
}
