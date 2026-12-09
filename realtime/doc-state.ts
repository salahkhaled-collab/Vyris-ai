import { Extension } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { TiptapTransformer } from "@hocuspocus/transformer";
import * as Y from "yjs";

export const YDOC_FIELD = "default";
export const MAX_YDOC_BYTES = 5 * 1024 * 1024;
export const VERSION_EVERY_MS = 10 * 60 * 1000;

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

export function contentToYdoc(content: unknown): Y.Doc {
  const ok = content && typeof content === "object" && (content as { type?: unknown }).type === "doc";
  return TiptapTransformer.toYdoc(ok ? content : { type: "doc", content: [{ type: "paragraph" }] }, YDOC_FIELD, EXTENSIONS);
}

export function ydocToContent(doc: Y.Doc): { type: "doc"; content?: unknown[] } {
  return TiptapTransformer.fromYdoc(doc, YDOC_FIELD);
}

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

export function versionDue(lastByAuthor: Date | null, now: Date = new Date()): boolean {
  return !lastByAuthor || now.getTime() - lastByAuthor.getTime() >= VERSION_EVERY_MS;
}
