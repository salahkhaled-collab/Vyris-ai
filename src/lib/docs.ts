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

/** A minimal valid Tiptap document. */
export const EMPTY_DOC = { type: "doc", content: [{ type: "paragraph" }] };
