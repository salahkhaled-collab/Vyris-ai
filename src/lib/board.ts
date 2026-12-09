export interface BoardContent {
  type: "board";
  elements: unknown[];
  pending?: unknown[];
}

type El = { id?: unknown; version?: unknown; isDeleted?: unknown };

export function liveElements(elements: readonly unknown[]): unknown[] {
  return elements.filter((e) => !!e && typeof e === "object" && !(e as El).isDeleted);
}

export function boardSignature(elements: readonly unknown[]): string {
  return liveElements(elements)
    .map((e) => `${String((e as El).id)}:${String((e as El).version)}`)
    .join("|");
}

export function isBoardContent(v: unknown): v is BoardContent {
  return !!v && typeof v === "object" && (v as { type?: unknown }).type === "board" && Array.isArray((v as { elements?: unknown }).elements);
}
