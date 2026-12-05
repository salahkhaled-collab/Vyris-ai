// realtime/doc-state.ts
//
// Pure parts of the realtime server (ADR 0003 increment 3): the editor's
// schema, Tiptap JSON <-> Yjs, plain text and the version rule. No database,
// no network, so tests import this file directly.
//
// Keep EXTENSIONS in step with src/components/docs/RichTextEditor.tsx: a node
// or attribute missing here is dropped when an old doc is first loaded.

import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { TiptapTransformer } from "@hocuspocus/transformer";
import * as Y from "yjs";

/** The Y.XmlFragment the editor binds to (Tiptap Collaboration's default `field`). */
export const YDOC_FIELD = "default";
/** Largest encoded Yjs state we load or store. */
export const MAX_YDOC_BYTES = 5 * 1024 * 1024;
/** Same as VERSION_EVERY_MS in src/lib/docs.ts (tests check they match). */
export const VERSION_EVERY_MS = 10 * 60 * 1000;

// Same as AutoDir in RichTextEditor.tsx (schema only: rendering does not matter here).
const AutoDir = Extension.create({
  name: "autoDir",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "blockquote", "listItem", "bulletList", "orderedList", "codeBlock"],
        attributes: { dir: { default: "auto" } },
      },
    ];
  },
});

export const EXTENSIONS = [StarterKit.configure({ heading: { levels: [1, 2, 3] } }), Link.configure({ openOnClick: false, autolink: true }), AutoDir];

/** A Y.Doc holding the Tiptap JSON `content` (used when the row has no ydoc yet). */
export function contentToYdoc(content: unknown): Y.Doc {
  const ok = content && typeof content === "object" && (content as { type?: unknown }).type === "doc";
  return TiptapTransformer.toYdoc(ok ? content : { type: "doc", content: [{ type: "paragraph" }] }, YDOC_FIELD, EXTENSIONS);
}

/** Tiptap JSON of the Y.Doc: the readable copy saved in Doc.content. */
export function ydocToContent(doc: Y.Doc): { type: "doc"; content?: unknown[] } {
  return TiptapTransformer.fromYdoc(doc, YDOC_FIELD);
}

/** Copy of docText in src/lib/docs.ts (that file uses path aliases); tests check they agree. */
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

/** Copy of versionDue in src/lib/docs.ts: a snapshot is due when the author has none in the window. */
export function versionDue(lastByAuthor: Date | null, now: Date = new Date()): boolean {
  return !lastByAuthor || now.getTime() - lastByAuthor.getTime() >= VERSION_EVERY_MS;
}
