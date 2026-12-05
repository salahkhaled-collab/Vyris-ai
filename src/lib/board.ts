// src/lib/board.ts
//
// Whiteboard helpers (ADR 0003 increment 4), client-safe and pure.

export interface BoardContent {
  type: "board";
  elements: unknown[];
  /**
   * Element skeletons added outside the editor (the assistant's stickies). The editor
   * turns them into real elements when the board opens and saves; then they're gone.
   */
  pending?: unknown[];
}

type El = { id?: unknown; version?: unknown; isDeleted?: unknown };

/** Elements worth storing: deleted ones are dropped (Excalidraw keeps them for undo). */
export function liveElements(elements: readonly unknown[]): unknown[] {
  return elements.filter((e) => !!e && typeof e === "object" && !(e as El).isDeleted);
}

/** Changes only when the drawing changes (ids + versions of live elements), not on pointer moves. */
export function boardSignature(elements: readonly unknown[]): string {
  return liveElements(elements)
    .map((e) => `${String((e as El).id)}:${String((e as El).version)}`)
    .join("|");
}

export function isBoardContent(v: unknown): v is BoardContent {
  return !!v && typeof v === "object" && (v as { type?: unknown }).type === "board" && Array.isArray((v as { elements?: unknown }).elements);
}
