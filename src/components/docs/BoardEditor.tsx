"use client";

// Whiteboard (ADR 0003 increment 4): an Excalidraw canvas stored as a Doc of
// kind BOARD with content { type: "board", elements }. Loaded only on demand
// (next/dynamic, no SSR). Single editor for now; saves go through the same
// autosave as documents.
import { useCallback, useRef } from "react";
import dynamic from "next/dynamic";
import { boardSignature, liveElements, type BoardContent } from "@/lib/board";

const Excalidraw = dynamic(async () => (await import("@excalidraw/excalidraw")).Excalidraw, {
  ssr: false,
  loading: () => <div className="h-full grid place-items-center text-sm text-muted">Loading board...</div>,
});

export default function BoardEditor({
  content,
  editable = true,
  onChange,
  height = "70vh",
}: {
  content: BoardContent | null;
  editable?: boolean;
  onChange?: (content: BoardContent) => void;
  height?: string;
}) {
  // Excalidraw calls onChange on every pointer move; only real drawing changes are saved.
  const last = useRef(boardSignature(content?.elements ?? []));
  // Excalidraw normalizes loaded elements (bumps versions) and reports that as a change;
  // its first report is the baseline, not an edit (saving it caused a false "someone else changed this").
  const seen = useRef(false);
  const handle = useCallback(
    (elements: readonly unknown[]) => {
      const sig = boardSignature(elements);
      if (!seen.current) {
        seen.current = true;
        last.current = sig;
        return;
      }
      if (!editable || !onChange) return;
      if (sig === last.current) return;
      last.current = sig;
      onChange({ type: "board", elements: liveElements(elements) });
    },
    [editable, onChange]
  );

  return (
    <div className="rounded-xl border border-line overflow-hidden bg-panel" style={{ height }}>
      <Excalidraw
        initialData={{ elements: (content?.elements ?? []) as never[], appState: { viewBackgroundColor: "#ffffff" } }}
        viewModeEnabled={!editable}
        onChange={(elements) => handle(elements)}
        UIOptions={{ tools: { image: false }, canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: true } }}
      />
    </div>
  );
}
