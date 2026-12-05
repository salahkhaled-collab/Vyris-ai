// Client helpers for rich-text docs (ADR 0003, increment 2): list rows,
// relative times and the editor's autosave. Pure apart from createDoc (fetch).

export type DocKind = "DOC" | "NOTE" | "BOARD";
export type DocVisibility = "PRIVATE" | "PROJECT";
export type SaveState = "idle" | "saving" | "saved" | "error" | "conflict";

export interface DocListItem {
  id: string;
  title: string;
  kind: DocKind;
  visibility: DocVisibility;
  projectId: string | null;
  project: { id: string; title: string } | null;
  owner: { id: string; name: string | null };
  updatedAt: string;
  preview: string;
}

/** Autosave waits this long after the last keystroke. */
export const SAVE_DELAY_MS = 1200;

/** "just now", "5m ago", "3h ago", "2d ago", then a short date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export function saveLabel(state: SaveState): string {
  switch (state) {
    case "saving":
      return "Saving…";
    case "saved":
      return "Saved";
    case "error":
      return "Couldn't save";
    case "conflict":
      return "Not saved: someone else changed this";
    default:
      return "";
  }
}

export const docTitle = (d: { title: string; kind: DocKind }) => d.title.trim() || (d.kind === "NOTE" ? "Untitled note" : d.kind === "BOARD" ? "Untitled board" : "Untitled doc");

export function docsQuery(projectId?: string | null, q?: string): string {
  const p = new URLSearchParams();
  if (projectId) p.set("projectId", projectId);
  if (q?.trim()) p.set("q", q.trim());
  const s = p.toString();
  return `/api/docs${s ? `?${s}` : ""}`;
}

/** Creates a doc and returns its id; throws with a readable message. */
export async function createDoc(body: { kind?: DocKind; projectId?: string; visibility?: DocVisibility; title?: string }): Promise<string> {
  const res = await fetch("/api/docs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.doc?.id) throw new Error(data.message ?? "Couldn't create the document.");
  return data.doc.id as string;
}

/**
 * Autosave bookkeeping, independent of React. `change` records the newest
 * title/content and (re)starts the timer; `flush` sends now. One request at a
 * time: edits made while a save is in flight are sent right after it.
 * `send` returns the server's new updatedAt, "conflict" (409) or throws.
 */
export interface Pending {
  title?: string;
  content?: unknown;
}
export function createAutosave(opts: {
  delay: number;
  send: (changes: Pending, baseUpdatedAt: string) => Promise<string | "conflict">;
  onState: (s: SaveState) => void;
  base: string;
}) {
  let base = opts.base;
  let pending: Pending = {};
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight: Promise<void> | null = null;
  let blocked = false; // after a conflict, nothing is sent until resolve()
  let paused = false; // after an error, no automatic retry until the next edit (Retry/blur still flush)

  const hasPending = () => "title" in pending || "content" in pending;

  async function flush(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = null;
    if (inFlight) {
      await inFlight;
      return flush();
    }
    if (blocked || !hasPending()) return;
    const sending = pending;
    pending = {};
    opts.onState("saving");
    inFlight = (async () => {
      try {
        const r = await opts.send(sending, base);
        if (r === "conflict") {
          pending = { ...sending, ...pending };
          blocked = true;
          opts.onState("conflict");
          return;
        }
        base = r;
        paused = false;
        opts.onState(hasPending() ? "saving" : "saved");
      } catch {
        pending = { ...sending, ...pending };
        // Stop the automatic retry; the next edit or the Retry button sends again (a permanent error, like a too-large doc, must not be re-sent every second).
        paused = true;
        opts.onState("error");
      }
    })();
    await inFlight;
    inFlight = null;
    if (hasPending() && !blocked && !paused && !timer) timer = setTimeout(() => void flush(), opts.delay);
  }

  return {
    change(c: Pending) {
      pending = { ...pending, ...c };
      paused = false;
      if (timer) clearTimeout(timer);
      if (!blocked) timer = setTimeout(() => void flush(), opts.delay);
    },
    flush,
    hasPending,
    get base() {
      return base;
    },
    /** New base after a reload/restore/visibility change. `keep` = changes to re-send (Keep mine); omit to discard local changes. */
    resolve(newBase: string, keep?: Pending) {
      base = newBase;
      blocked = false;
      pending = keep ?? {};
      if (hasPending()) return flush();
      opts.onState("idle");
    },
    /** The server moved updatedAt for another reason (sharing change); keep pending edits. */
    rebase(newBase: string) {
      base = newBase;
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
  };
}
