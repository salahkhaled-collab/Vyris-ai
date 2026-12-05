// src/lib/docs.ts
//
// Who can see and edit a Doc (ADR 0003 increment 2). One rule, used by every
// docs route, the comments API (target DOC) and the 3D space:
//   PRIVATE: only its owner.
//   PROJECT: everyone who can see its project (scopeFilter), and they can edit.
// Always inside the active workspace. A PROJECT doc must have a project.

import { scopeFilter, type Scope } from "@/lib/ai/scope";

export const DOC_TITLE_MAX = 200;
/** Serialized Tiptap JSON limit per save (about 1 MB). */
export const DOC_CONTENT_MAX_BYTES = 1_000_000;
/** One version snapshot per author per this window; saves in between update the doc only. */
export const VERSION_EVERY_MS = 10 * 60 * 1000;

/** `where` for docs the caller can read (and edit: same rule). */
export function docAccessWhere(scope: Scope) {
  return {
    workspaceId: scope.workspaceId,
    OR: [{ ownerId: scope.userId }, { visibility: "PROJECT" as const, project: scopeFilter(scope) }],
  };
}

/** Plain text from Tiptap JSON (for search, previews and the AI). */
export function docText(node: unknown, max = 100_000): string {
  const out: string[] = [];
  let len = 0;
  const walk = (n: unknown) => {
    if (len >= max || !n || typeof n !== "object") return;
    const o = n as { type?: unknown; text?: unknown; content?: unknown };
    if (typeof o.text === "string") {
      out.push(o.text);
      len += o.text.length;
    }
    if (Array.isArray(o.content)) {
      for (const c of o.content) walk(c);
      if (o.type === "paragraph" || o.type === "heading" || o.type === "listItem") out.push("\n");
    }
  };
  walk(node);
  return out.join("").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
}

/** Plain text of either kind of content (rich-text doc or whiteboard). */
export function contentText(content: unknown): string {
  return (content as { type?: unknown } | null)?.type === "board" ? boardText(content) : docText(content);
}

/** A board must keep board content and a doc/note must keep rich-text content. */
export function contentMatchesKind(kind: string, content: unknown): boolean {
  return ((content as { type?: unknown } | null)?.type === "board") === (kind === "BOARD");
}

/**
 * Plain text (as an AI writes it) to Tiptap JSON: "# "/"## " headings, "- " bullets,
 * other lines paragraphs. Blank lines separate blocks.
 */
export function textToDoc(text: string): { type: "doc"; content: unknown[] } {
  const content: unknown[] = [];
  let bullets: unknown[] | null = null;
  const para = (t: string) => (t ? { type: "paragraph", content: [{ type: "text", text: t }] } : { type: "paragraph" });
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const b = /^[-*•]\s+(.*)$/.exec(line);
    if (b) {
      if (!bullets) content.push({ type: "bulletList", content: (bullets = []) });
      bullets.push({ type: "listItem", content: [para(b[1])] });
      continue;
    }
    bullets = null;
    if (!line) continue;
    const h = /^(#{1,3})\s+(.*)$/.exec(line);
    content.push(h ? { type: "heading", attrs: { level: h[1].length }, content: [{ type: "text", text: h[2] }] } : para(line));
  }
  return { type: "doc", content: content.length ? content : [{ type: "paragraph" }] };
}

/** A minimal valid Tiptap document. */
export const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };

export const DOC_KINDS = ["DOC", "NOTE", "BOARD"] as const;

/** An empty whiteboard (Excalidraw scene: elements only; no app state or embedded files are stored). */
export const EMPTY_BOARD = { type: "board", elements: [] as string[] };

/** Text written on a board (text elements), for search, previews and the AI. */
export function boardText(content: unknown, max = 100_000): string {
  const els = (content as { elements?: unknown })?.elements;
  if (!Array.isArray(els)) return "";
  const texts = els
    .filter((e): e is { type: string; text: string; isDeleted?: boolean } => !!e && typeof e === "object" && (e as { type?: unknown }).type === "text" && typeof (e as { text?: unknown }).text === "string" && !(e as { isDeleted?: boolean }).isDeleted)
    .map((e) => e.text);
  // Stickies the assistant added that the editor hasn't placed yet still count for search and the AI.
  const pending = (content as { pending?: unknown })?.pending;
  if (Array.isArray(pending)) {
    for (const p of pending) {
      const t = (p as { label?: { text?: unknown } } | null)?.label?.text;
      if (typeof t === "string" && t) texts.push(t);
    }
  }
  return texts.join("\n").slice(0, max);
}
export const DOC_VISIBILITIES = ["PRIVATE", "PROJECT"] as const;
export const DOC_PREVIEW_CHARS = 160;
export const CONFLICT_MESSAGE = "Someone else changed this document. Reload to see their version.";

/** What GET/PATCH /api/docs/[id] return (plus canManage, added by toDocJson). */
export const docSelect = {
  id: true,
  title: true,
  kind: true,
  visibility: true,
  projectId: true,
  project: { select: { id: true, title: true } },
  owner: { select: { id: true, name: true } },
  content: true,
  updatedAt: true,
  updatedById: true,
} as const;

/** Trimmed title of at most DOC_TITLE_MAX characters; empty or missing becomes "Untitled". */
export function cleanDocTitle(v: unknown): string {
  return (typeof v === "string" ? v.trim().slice(0, DOC_TITLE_MAX).trim() : "") || "Untitled";
}

/** Tiptap JSON is accepted only as { type: "doc", ... } within DOC_CONTENT_MAX_BYTES serialized. */
export function checkDocContent(v: unknown): { ok: true } | { ok: false; status: 400 | 413; error: string; message: string } {
  const t = (v as { type?: unknown } | null)?.type;
  const board = t === "board" && Array.isArray((v as { elements?: unknown }).elements);
  if (!v || typeof v !== "object" || Array.isArray(v) || (t !== "doc" && !board)) {
    return { ok: false, status: 400, error: "invalid_content", message: "The document content is not valid." };
  }
  if (Buffer.byteLength(JSON.stringify(v), "utf8") > DOC_CONTENT_MAX_BYTES) {
    return { ok: false, status: 413, error: "content_too_large", message: "This document is too large to save." };
  }
  return { ok: true };
}

/** The editor's baseUpdatedAt as a Date, or null when missing or not a valid ISO time. */
export function parseBaseUpdatedAt(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** True when the doc changed since the editor loaded it (base is the updatedAt it loaded). */
export function isEditConflict(current: Date, base: Date): boolean {
  return current.getTime() !== base.getTime();
}

/** A new version snapshot (and an "edited" event) is due when the author has none in the window. */
export function versionDue(lastByAuthor: Date | null, now: Date = new Date()): boolean {
  return !lastByAuthor || now.getTime() - lastByAuthor.getTime() >= VERSION_EVERY_MS;
}

/** projectId for activity events and comments: private docs stay out of project feeds. */
export function docEventProject(doc: { visibility: string; projectId: string | null }): string | null {
  return doc.visibility === "PROJECT" ? doc.projectId : null;
}

export function docPreview(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, DOC_PREVIEW_CHARS);
}
