"use client";

// Tiptap editor for docs (ADR 0003, increment 2). Client-only: the page loads
// it with next/dynamic (ssr: false) and Tiptap renders after mount.
import { useEffect, useState } from "react";
import { EditorContent, Extension, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Collaboration from "@tiptap/extension-collaboration";
import CollaborationCursor from "@tiptap/extension-collaboration-cursor";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import { Bold, Heading1, Heading2, Italic, Link2, List, ListOrdered, Quote } from "lucide-react";
import { cn } from "@/lib/utils";

// Every block gets dir="auto" so Arabic paragraphs flow right-to-left on their own.
const AutoDir = Extension.create({
  name: "autoDir",
  addGlobalAttributes() {
    return [
      {
        types: ["paragraph", "heading", "blockquote", "listItem", "bulletList", "orderedList", "codeBlock"],
        attributes: { dir: { default: "auto", parseHTML: () => "auto", renderHTML: () => ({ dir: "auto" }) } },
      },
    ];
  },
});

// Block styles with Tailwind variants: no typography plugin, no global CSS.
const PROSE = cn(
  "min-h-[50vh] focus:outline-none text-[15px] leading-7 text-ink-text",
  "[&_h1]:font-display [&_h1]:text-2xl [&_h1]:mt-6 [&_h1]:mb-2 [&_h2]:font-display [&_h2]:text-xl [&_h2]:mt-5 [&_h2]:mb-2 [&_h3]:font-medium [&_h3]:mt-4",
  "[&_p]:my-2 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:ps-6 [&_ol]:ps-6 [&_li]:my-1",
  "[&_blockquote]:border-s-2 [&_blockquote]:border-brass [&_blockquote]:ps-4 [&_blockquote]:text-muted",
  "[&_code]:font-mono [&_code]:text-[13px] [&_code]:bg-panel-2 [&_code]:rounded [&_code]:px-1 [&_pre]:bg-panel-2 [&_pre]:rounded-lg [&_pre]:p-3 [&_pre_code]:bg-transparent",
  "[&_a]:text-brass [&_a]:underline",
  "[&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)] [&_.is-editor-empty:first-child]:before:text-muted [&_.is-editor-empty:first-child]:before:float-left [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:pointer-events-none"
);

// Other people's carets and name labels (rendered by CollaborationCursor, colour set inline per user).
const CURSOR_CSS = `
.collaboration-cursor__caret{position:relative;margin-left:-1px;margin-right:-1px;border-left:1px solid;border-right:1px solid;word-break:normal;pointer-events:none}
.collaboration-cursor__label{position:absolute;top:-1.4em;left:-1px;font-size:11px;font-weight:500;line-height:normal;white-space:nowrap;color:#fff;padding:1px 6px;border-radius:4px 4px 4px 0;user-select:none}
`;

/** Live co-editing: the synced provider and how this person appears to others. */
export interface Collab {
  provider: HocuspocusProvider;
  user: { name: string; color: string };
}

export interface RichTextEditorProps {
  content: JSONContent | null;
  editable?: boolean;
  placeholder?: string;
  onChange?: (json: JSONContent) => void;
  onBlur?: () => void;
  /** Gives the page the editor so it can replace content (reload, restore). */
  onReady?: (editor: Editor) => void;
  /** When set, the body comes from the shared Y.Doc instead of `content`. */
  collab?: Collab | null;
}

export default function RichTextEditor({ content, editable = true, placeholder = "Start writing...", onChange, onBlur, onReady, collab }: RichTextEditorProps) {
  const editor = useEditor({
    immediatelyRender: false,
    editable,
    // Live: the server seeds the Y.Doc from the saved content, so the editor starts empty.
    content: collab ? undefined : content ?? "",
    extensions: [
      // Collaboration brings its own undo, so StarterKit's history is off when live.
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, ...(collab ? { history: false as const } : {}) }),
      Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer nofollow", target: "_blank" } }),
      Placeholder.configure({ placeholder }),
      AutoDir,
      ...(collab
        ? [Collaboration.configure({ document: collab.provider.document }), CollaborationCursor.configure({ provider: collab.provider, user: collab.user })]
        : []),
    ],
    editorProps: { attributes: { class: PROSE, dir: "auto", "aria-label": "Document body", role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON()),
    onBlur: () => onBlur?.(),
  });

  useEffect(() => {
    if (editor) onReady?.(editor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);

  if (!editor) return <div className="min-h-[50vh] text-sm text-muted">Loading editor...</div>;
  return (
    <div>
      {collab && <style>{CURSOR_CSS}</style>}
      {editable && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor }) {
  const [, rerender] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");

  // Re-render on selection changes so the active states stay right.
  useEffect(() => {
    const bump = () => rerender((n) => n + 1);
    editor.on("transaction", bump);
    return () => {
      editor.off("transaction", bump);
    };
  }, [editor]);

  const run = () => editor.chain().focus();
  const buttons = [
    { label: "Heading 1", icon: Heading1, active: editor.isActive("heading", { level: 1 }), go: () => run().toggleHeading({ level: 1 }).run() },
    { label: "Heading 2", icon: Heading2, active: editor.isActive("heading", { level: 2 }), go: () => run().toggleHeading({ level: 2 }).run() },
    { label: "Bold (Ctrl+B)", icon: Bold, active: editor.isActive("bold"), go: () => run().toggleBold().run() },
    { label: "Italic (Ctrl+I)", icon: Italic, active: editor.isActive("italic"), go: () => run().toggleItalic().run() },
    { label: "Bulleted list", icon: List, active: editor.isActive("bulletList"), go: () => run().toggleBulletList().run() },
    { label: "Numbered list", icon: ListOrdered, active: editor.isActive("orderedList"), go: () => run().toggleOrderedList().run() },
    { label: "Quote", icon: Quote, active: editor.isActive("blockquote"), go: () => run().toggleBlockquote().run() },
  ];

  function applyLink() {
    const url = href.trim();
    // Only web and mail links; "javascript:" and other schemes are refused.
    const safe = /^(https?:|mailto:)/i.test(url) ? url : /^[a-z][a-z0-9+.-]*:/i.test(url) ? null : `https://${url}`;
    if (!url) run().extendMarkRange("link").unsetLink().run();
    else if (safe) run().extendMarkRange("link").setLink({ href: safe }).run();
    setLinkOpen(false);
  }

  return (
    <div className="sticky top-0 z-10 bg-panel border-b border-line -mx-1 px-1 py-1.5 mb-3">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5">
        {buttons.map((b) => (
          <button
            key={b.label}
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={b.go}
            aria-label={b.label}
            title={b.label}
            aria-pressed={b.active}
            className={cn("p-1.5 rounded-lg", b.active ? "bg-brass-soft text-brass" : "text-muted hover:text-ink-text hover:bg-panel-2")}
          >
            <b.icon className="w-4 h-4" strokeWidth={1.9} />
          </button>
        ))}
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setHref(editor.getAttributes("link").href ?? "");
            setLinkOpen((o) => !o);
          }}
          aria-label="Link"
          title="Link"
          aria-pressed={editor.isActive("link")}
          aria-expanded={linkOpen}
          className={cn("p-1.5 rounded-lg", editor.isActive("link") ? "bg-brass-soft text-brass" : "text-muted hover:text-ink-text hover:bg-panel-2")}
        >
          <Link2 className="w-4 h-4" strokeWidth={1.9} />
        </button>
      </div>
      {linkOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            applyLink();
          }}
          className="flex items-center gap-2 mt-1.5"
        >
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setLinkOpen(false)}
            placeholder="https://... (empty removes the link)"
            aria-label="Link address"
            className="flex-1 min-w-0 bg-panel-2 border border-line rounded-lg px-3 py-1.5 text-xs placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass"
          />
          <button type="submit" className="px-3 py-1.5 rounded-lg text-xs font-medium bg-brass text-white">
            Apply
          </button>
        </form>
      )}
    </div>
  );
}
