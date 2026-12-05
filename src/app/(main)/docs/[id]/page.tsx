"use client";

// One rich-text doc (ADR 0003, increment 2): title, Tiptap body, autosave with
// conflict handling, sharing, version history, comments.
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Editor, JSONContent } from "@tiptap/react";
import type { HocuspocusProvider } from "@hocuspocus/provider";
import type { Collab } from "@/components/docs/RichTextEditor";
import { isBoardContent, type BoardContent } from "@/lib/board";
import { ArrowLeft, History, Lock, MessageSquare, Sparkles, Trash2, Users, X } from "lucide-react";
import { openAskVyris } from "@/lib/ask-vyris";
import { AI_ACTION_EVENT } from "@/components/ai/PendingActions";
import { Topbar } from "@/components/layout/Topbar";
import { Panel } from "@/components/ui/Panel";
import { Comments } from "@/components/comments/Comments";
import { cn } from "@/lib/utils";
import { SAVE_DELAY_MS, createAutosave, docTitle, saveLabel, timeAgo, type DocKind, type DocVisibility, type Pending, type SaveState } from "@/lib/doc-editor";

// Tiptap loads only on this page, in the browser.
const BoardEditor = dynamic(() => import("@/components/docs/BoardEditor"), { ssr: false });
const RichTextEditor = dynamic(() => import("@/components/docs/RichTextEditor"), {
  ssr: false,
  loading: () => <div className="min-h-[50vh] text-sm text-muted">Loading editor...</div>,
});

interface FullDoc {
  id: string;
  title: string;
  kind: DocKind;
  visibility: DocVisibility;
  projectId: string | null;
  project: { id: string; title: string } | null;
  owner: { id: string; name: string | null };
  content: JSONContent | null;
  updatedAt: string;
  updatedBy: { id: string; name: string | null } | null;
  canManage: boolean;
}
interface Version {
  id: string;
  title: string;
  createdAt: string;
  author: { id: string; name: string | null };
}

const NOT_FOUND = "This document doesn't exist or isn't shared with you.";
const BTN = "px-3 py-1.5 rounded-lg text-xs font-medium";

// Live co-editing (ADR 0003 increment 3). "pending" until the realtime server
// syncs (live) or can't be reached in time / isn't configured (solo autosave).
// offline: live editing is switched on but this browser can't reach the server; the doc is read-only
// (saving through the normal API could be overwritten by the live copy).
type Mode = "pending" | "live" | "solo" | "offline";
type LinkStatus = "connecting" | "connected" | "disconnected";
const LIVE_CONNECT_TIMEOUT_MS = 8000;
const LINK_LABEL: Record<LinkStatus, string> = {
  connected: "Live",
  connecting: "Connecting…",
  disconnected: "Offline – changes will sync when back",
};
interface RealtimePass {
  enabled: boolean;
  url?: string;
  token?: string;
  user?: { id: string; name: string; color: string };
}

async function fetchDoc(id: string): Promise<FullDoc> {
  const r = await fetch(`/api/docs/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (r.status === 404) throw new Error(NOT_FOUND);
  if (!r.ok) throw new Error("Couldn't load the document. Refresh to try again.");
  return (await r.json()).doc;
}

export default function DocPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [doc, setDoc] = useState<FullDoc | null>(null);
  const [initial, setInitial] = useState<JSONContent | null>(null);
  // Boards: the last drawing the editor reported (for "Keep mine"), and a key to remount it (for "Load theirs").
  const boardRef = useRef<BoardContent | null>(null);
  const [boardKey, setBoardKey] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [state, setState] = useState<SaveState>("idle");
  const [conflictBy, setConflictBy] = useState<string | null | undefined>(undefined); // undefined = no conflict
  const [actionError, setActionError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<Mode>("pending");
  const [collab, setCollab] = useState<Collab | null>(null);
  const [retry, setRetry] = useState(0);
  const [link, setLink] = useState<LinkStatus>("connecting");
  const [others, setOthers] = useState<{ name: string; color: string }[]>([]);

  const modeRef = useRef<Mode>("pending");
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const editorRef = useRef<Editor | null>(null);
  const titleRef = useRef("");
  const leaving = useRef(false);
  const saver = useRef<ReturnType<typeof createAutosave> | null>(null);

  // The assistant added stickies to a board (approved in the chat): reload to place them.
  // With unsaved edits the browser asks first, so nothing is lost silently.
  useEffect(() => {
    const onAction = (e: Event) => {
      const d = (e as CustomEvent<{ tool?: string; docId?: string }>).detail;
      if (d?.tool !== "add_board_stickies" || d.docId !== params.id) return;
      void (async () => {
        await saver.current?.flush();
        window.location.reload();
      })();
    };
    window.addEventListener(AI_ACTION_EVENT, onAction);
    return () => window.removeEventListener(AI_ACTION_EVENT, onAction);
  }, [params.id]);

  // Load once and set up autosave against the loaded updatedAt.
  useEffect(() => {
    let active = true;
    fetchDoc(params.id)
      .then((d) => {
        if (!active) return;
        setDoc(d);
        setInitial(d.content);
        setTitle(d.title);
        titleRef.current = d.title;
        saver.current = createAutosave({
          delay: SAVE_DELAY_MS,
          base: d.updatedAt,
          onState: setState,
          send: async (changes: Pending, base: string) => {
            const put = (b: string) => {
              const body = JSON.stringify({ ...changes, baseUpdatedAt: b });
              return fetch(`/api/docs/${encodeURIComponent(d.id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body,
                // keepalive lets a save finish while the tab closes (browsers cap it near 64 KB).
                keepalive: leaving.current && body.length < 60_000,
              });
            };
            let res = await put(base);
            let data = await res.json().catch(() => ({}));
            // Live: the realtime server's saves move updatedAt all the time, so a title-only change retries once on the newest one.
            if (res.status === 409 && modeRef.current === "live" && changes.content === undefined) {
              const cur = await fetchDoc(d.id).catch(() => null);
              if (cur) {
                res = await put(cur.updatedAt);
                data = await res.json().catch(() => ({}));
              }
            }
            if (res.status === 409) {
              setConflictBy(data.updatedBy?.name ?? null);
              return "conflict";
            }
            if (!res.ok || !data.doc) throw new Error(data.message);
            setDoc((cur) => (cur ? { ...cur, ...data.doc, content: cur.content } : cur));
            return data.doc.updatedAt as string;
          },
        });
      })
      .catch((e: Error) => active && setLoadError(e.message));
    return () => {
      active = false;
      // Navigating away inside the app: send what is left.
      void saver.current?.flush();
    };
  }, [params.id]);

  // Try live co-editing; fall back to solo autosave if it's off or doesn't sync in time.
  useEffect(() => {
    let active = true;
    let provider: HocuspocusProvider | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const url = `/api/docs/${encodeURIComponent(params.id)}/realtime`;
    const pass = async (): Promise<RealtimePass> => {
      const r = await fetch(url, { method: "POST", cache: "no-store" });
      return r.ok ? r.json() : { enabled: false };
    };
    const offline = () => {
      clearTimeout(timer);
      provider?.destroy();
      provider = null;
      providerRef.current = null;
      if (!active) return;
      modeRef.current = "offline";
      setCollab(null);
      setMode("offline");
    };
    const solo = () => {
      clearTimeout(timer);
      provider?.destroy();
      provider = null;
      providerRef.current = null;
      if (!active) return;
      modeRef.current = "solo";
      setCollab(null);
      setMode("solo");
    };

    void (async () => {
      const cfg = await pass().catch((): RealtimePass => ({ enabled: false }));
      if (!active) return;
      if (!cfg.enabled || !cfg.url || !cfg.token || !cfg.user) return solo();
      const { HocuspocusProvider } = await import("@hocuspocus/provider");
      if (!active) return;
      const user = { name: cfg.user.name, color: cfg.user.color };
      let first: string | null = cfg.token;
      let synced = false;
      timer = setTimeout(() => !synced && offline(), LIVE_CONNECT_TIMEOUT_MS);
      const p: HocuspocusProvider = new HocuspocusProvider({
        url: cfg.url,
        name: params.id,
        // Passes last 10 minutes: every connect after the first asks for a fresh one.
        token: async () => {
          if (first) {
            const t = first;
            first = null;
            return t;
          }
          return (await pass().catch((): RealtimePass => ({ enabled: false }))).token ?? "";
        },
        onSynced: ({ state }) => {
          if (!state || synced || !active) return;
          synced = true;
          clearTimeout(timer);
          providerRef.current = p;
          modeRef.current = "live";
          setCollab({ provider: p, user });
          setMode("live");
        },
        onStatus: ({ status }) => active && setLink(status as LinkStatus),
        // Live editing is on: before the first sync a failure means read-only (offline), never solo saving,
        // because the live copy could overwrite solo saves. After it, the provider keeps reconnecting.
        onAuthenticationFailed: () => !synced && offline(),
        onClose: () => !synced && offline(),
        onAwarenessChange: ({ states }) => {
          if (!active) return;
          const seen = new Map<string, { name: string; color: string }>();
          for (const s of states) {
            const u = s.user as { name?: string; color?: string } | undefined;
            if (s.clientId === p.document.clientID || !u?.name) continue;
            seen.set(u.name, { name: u.name, color: u.color ?? "#9c8f7d" });
          }
          setOthers([...seen.values()]);
        },
      });
      provider = p;
    })();

    return () => {
      active = false;
      clearTimeout(timer);
      provider?.destroy();
      providerRef.current = null;
    };
  }, [params.id, retry]);

  // Save when the tab is hidden or closed.
  useEffect(() => {
    const away = () => {
      if (document.visibilityState === "hidden") {
        leaving.current = true;
        void saver.current?.flush();
      } else leaving.current = false;
    };
    const hide = () => {
      leaving.current = true;
      void saver.current?.flush();
    };
    // Large docs can't be sent reliably while the tab closes, so ask before leaving with unsaved changes.
    const warn = (e: BeforeUnloadEvent) => {
      const unsynced = (providerRef.current?.unsyncedChanges ?? 0) > 0;
      if (!saver.current?.hasPending() && !unsynced) return;
      void saver.current?.flush();
      e.preventDefault();
      e.returnValue = "";
    };
    document.addEventListener("visibilitychange", away);
    window.addEventListener("pagehide", hide);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("beforeunload", warn);
    };
  }, []);

  // Live: the body syncs and is saved by the realtime server, so only solo mode autosaves content.
  const onChange = useCallback((json: JSONContent) => {
    if (modeRef.current !== "live") saver.current?.change({ content: json });
  }, []);
  const onBlur = useCallback(() => void saver.current?.flush(), []);
  const onReady = useCallback((e: Editor) => (editorRef.current = e), []);

  /** Replace what is on screen with the server's doc (reload, restore). */
  function showServer(d: FullDoc) {
    setDoc(d);
    setTitle(d.title);
    titleRef.current = d.title;
    // Live: the body already shows everyone's edits; restore pushes its content separately.
    if (modeRef.current !== "live") editorRef.current?.commands.setContent(d.content ?? "", false);
    if (d.kind === "BOARD") {
      setInitial(d.content);
      boardRef.current = null;
      setBoardKey((k) => k + 1);
    }
  }

  async function loadTheirs() {
    setBusy(true);
    try {
      const d = await fetchDoc(params.id);
      showServer(d);
      setConflictBy(undefined);
      saver.current?.resolve(d.updatedAt);
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't reload.");
    } finally {
      setBusy(false);
    }
  }

  async function keepMine() {
    setBusy(true);
    try {
      const d = await fetchDoc(params.id);
      setConflictBy(undefined);
      const server = d.content as { pending?: unknown[] } | null;
      const content =
        d.kind === "BOARD"
          ? boardRef.current && ({ ...boardRef.current, ...(server?.pending?.length ? { pending: server.pending } : {}) } as unknown as JSONContent)
          : modeRef.current === "live"
            ? undefined
            : editorRef.current?.getJSON();
      await saver.current?.resolve(d.updatedAt, { title: titleRef.current, ...(content ? { content } : {}) });
    } catch (e) {
      setActionError(e instanceof Error ? e.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  async function share(value: string) {
    if (!doc) return;
    setActionError(null);
    await saver.current?.flush();
    const body = value ? { visibility: "PROJECT", projectId: value } : { visibility: "PRIVATE" };
    const res = await fetch(`/api/docs/${encodeURIComponent(doc.id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.doc) {
      setActionError(data.message ?? "Couldn't change who can see this.");
      return;
    }
    setDoc((cur) => (cur ? { ...cur, ...data.doc, content: cur.content } : cur));
    saver.current?.rebase(data.doc.updatedAt);
  }

  async function remove() {
    if (!doc) return;
    setBusy(true);
    saver.current?.cancel();
    const res = await fetch(`/api/docs/${encodeURIComponent(doc.id)}`, { method: "DELETE" });
    if (res.ok) {
      saver.current = null;
      router.push("/documents");
      return;
    }
    const data = await res.json().catch(() => ({}));
    setActionError(data.message ?? "Couldn't delete the document.");
    setBusy(false);
    setConfirmDelete(false);
  }

  if (loadError) {
    return (
      <>
        <Topbar eyebrow="Documents" title="Document" />
        <main className="flex-1 overflow-y-auto px-6 lg:px-10 py-8">
          <Panel className="p-10 text-center max-w-md mx-auto">
            <div className="text-sm font-medium mb-3" role="alert">
              {loadError}
            </div>
            <Link href="/documents" className={cn(BTN, "inline-flex bg-brass text-white")}>
              Back to documents
            </Link>
          </Panel>
        </main>
      </>
    );
  }

  // Boards get the whole page (Miro-style); comments open in a side panel.
  const isBoard = doc?.kind === "BOARD";

  return (
    <>
      <Topbar eyebrow={doc?.kind === "NOTE" ? "Note" : doc?.kind === "BOARD" ? "Board" : "Doc"} title={doc ? docTitle({ title, kind: doc.kind }) : "Loading..."} />
      {/* Boards use the full height: skip the layout's bottom space for the floating assistant button. */}
      <main className={cn("flex-1 min-h-0 overflow-y-auto scroll-thin lg:overflow-hidden lg:flex", isBoard && "lg:!pb-2")}>
        <div className={cn("flex-1 min-w-0 scroll-thin", isBoard ? "px-3 lg:px-5 py-3 lg:flex lg:flex-col lg:overflow-hidden" : "px-4 lg:px-10 py-6 lg:overflow-y-auto")}>
          <div className={isBoard ? "space-y-3 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col" : "max-w-3xl mx-auto space-y-4"}>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <Link href={isBoard ? "/boards" : "/documents"} className="flex items-center gap-1 text-muted hover:text-ink-text">
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.9} />
                {isBoard ? "Whiteboards" : "Documents"}
              </Link>
              {mode === "live" && (
                <span className="flex flex-wrap items-center gap-2 text-muted" aria-live="polite">
                  <span className={cn(link === "disconnected" && "text-red-500")}>{LINK_LABEL[link]}</span>
                  {others.length > 0 && (
                    <span className="flex items-center gap-1.5">
                      {others.map((o) => (
                        <span key={o.name} className="w-2 h-2 rounded-full" style={{ backgroundColor: o.color }} aria-hidden />
                      ))}
                      <span dir="auto">{others.map((o) => o.name).join(", ")} editing</span>
                    </span>
                  )}
                </span>
              )}
              <span className={cn("ms-auto", state === "error" || state === "conflict" ? "text-red-500" : "text-muted")} aria-live="polite">
                {saveLabel(state) ||
                  (doc && `Edited ${timeAgo(doc.updatedAt)}${doc.updatedBy?.name ? ` by ${doc.updatedBy.name}` : ""}`)}
              </span>
              {state === "error" && (
                <button onClick={() => void saver.current?.flush()} className="text-brass font-medium hover:underline">
                  Retry
                </button>
              )}
            </div>

            {doc && (
              <div className="flex flex-wrap items-center gap-2">
                {doc.canManage ? (
                  <ShareControl doc={doc} onChange={(v) => void share(v)} />
                ) : (
                  <span className="flex items-center gap-1 text-[11px] px-2 py-1 rounded-full bg-panel-2 text-muted">
                    <Users className="w-3 h-3" strokeWidth={1.75} />
                    Shared with {doc.project?.title ?? "project"} · owner {doc.owner.name ?? "unknown"}
                  </span>
                )}
                <button
                  onClick={() => setHistoryOpen((o) => !o)}
                  aria-pressed={historyOpen}
                  className={cn(BTN, "flex items-center gap-1.5", historyOpen ? "bg-brass-soft text-brass" : "bg-panel-2")}
                >
                  <History className="w-3.5 h-3.5" strokeWidth={1.9} />
                  Version history
                </button>
                {isBoard && (
                  <button
                    onClick={() => setCommentsOpen((o) => !o)}
                    aria-pressed={commentsOpen}
                    className={cn(BTN, "flex items-center gap-1.5", commentsOpen ? "bg-brass-soft text-brass" : "bg-panel-2")}
                  >
                    <MessageSquare className="w-3.5 h-3.5" strokeWidth={1.9} />
                    Comments
                  </button>
                )}
                <button
                  onClick={() =>
                    openAskVyris({
                      prompt: `Read the ${doc.kind === "BOARD" ? "board" : "doc"} with id ${doc.id}. Summarize it, list open questions and suggest tasks.`,
                    })
                  }
                  className={cn(BTN, "flex items-center gap-1.5 bg-panel-2")}
                >
                  <Sparkles className="w-3.5 h-3.5" strokeWidth={1.9} />
                  Ask Vyris
                </button>
                {doc.canManage &&
                  (confirmDelete ? (
                    <span className="flex items-center gap-2 text-xs">
                      Delete for everyone?
                      <button onClick={() => void remove()} disabled={busy} className={cn(BTN, "bg-red-600 text-white disabled:opacity-60")}>
                        Delete
                      </button>
                      <button onClick={() => setConfirmDelete(false)} className={cn(BTN, "bg-panel-2")}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button onClick={() => setConfirmDelete(true)} className={cn(BTN, "flex items-center gap-1.5 text-muted hover:text-red-500")}>
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1.9} />
                      Delete
                    </button>
                  ))}
              </div>
            )}

            {conflictBy !== undefined && (
              <div role="alert" className="rounded-xl border border-brass bg-brass-soft p-4 text-sm">
                <div className="font-medium text-brass">Someone else changed this document</div>
                <p className="text-xs text-muted mt-1">
                  {conflictBy ? `${conflictBy} saved` : "A newer version was saved"} while you were editing. Your latest changes are not saved yet.
                </p>
                <div className="flex flex-wrap gap-2 mt-3">
                  <button onClick={() => void loadTheirs()} disabled={busy} className={cn(BTN, "bg-panel border border-line disabled:opacity-60")}>
                    Load their version
                  </button>
                  <button onClick={() => void keepMine()} disabled={busy} className={cn(BTN, "bg-brass text-white disabled:opacity-60")}>
                    Keep mine
                  </button>
                </div>
              </div>
            )}

            {actionError && (
              <div role="alert" className="text-xs text-red-500">
                {actionError}
              </div>
            )}

            {!doc && <div className="text-sm text-muted py-8 text-center">Loading...</div>}

            {doc && (
              <Panel className={isBoard ? "p-2 lg:p-3 lg:flex-1 lg:min-h-0 lg:flex lg:flex-col" : "px-5 lg:px-8 py-6"}>
                <input
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    titleRef.current = e.target.value;
                    saver.current?.change({ title: e.target.value });
                  }}
                  onBlur={() => void saver.current?.flush()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      editorRef.current?.commands.focus("start");
                    }
                  }}
                  maxLength={200}
                  dir="auto"
                  placeholder={doc.kind === "NOTE" ? "Untitled note" : doc.kind === "BOARD" ? "Untitled board" : "Untitled doc"}
                  aria-label="Title"
                  className={cn("w-full bg-transparent font-display placeholder:text-muted focus:outline-none", isBoard ? "text-xl px-2 mb-2" : "text-3xl mb-4")}
                />
                {mode === "offline" && (
                  <div className="mb-3 rounded-lg border border-line bg-panel-2 px-3 py-2 text-xs text-ink-text" role="status">
                    Live editing can't connect right now, so this document is read-only.{" "}
                    <button onClick={() => { setMode("pending"); setRetry((n) => n + 1); }} className="text-brass font-medium hover:underline">
                      Retry
                    </button>
                  </div>
                )}
                {mode === "pending" ? (
                  <div className="min-h-[50vh] text-sm text-muted">Loading editor...</div>
                ) : (
                  doc.kind === "BOARD" ? (
                    <div className="h-[70vh] lg:h-auto lg:flex-1 lg:min-h-[420px]">
                    <BoardEditor
                      key={`${mode}-${boardKey}`}
                      content={isBoardContent(initial) ? initial : null}
                      editable={mode !== "offline"}
                      height="100%"
                      onChange={(c) => {
                        boardRef.current = c;
                        saver.current?.change({ content: c as unknown as JSONContent });
                      }}
                    />
                    </div>
                  ) : (
                    <RichTextEditor key={mode} content={initial} editable={mode !== "offline"} collab={collab} onChange={onChange} onBlur={onBlur} onReady={onReady} />
                  )
                )}
              </Panel>
            )}

            {doc && !isBoard && (
              <div className="pb-8">
                <div className="text-xs font-medium mb-2">Comments</div>
                <Comments targetKind="DOC" targetId={doc.id} />
              </div>
            )}
          </div>
        </div>

        {doc && isBoard && commentsOpen && (
          <aside className="lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-line bg-panel lg:overflow-y-auto scroll-thin p-4" aria-label="Comments">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-xs font-medium">Comments</h2>
              <button onClick={() => setCommentsOpen(false)} aria-label="Close comments" className="text-muted hover:text-ink-text">
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
            <Comments targetKind="DOC" targetId={doc.id} />
          </aside>
        )}

        {doc && historyOpen && (
          <aside className="lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-line bg-panel lg:overflow-y-auto scroll-thin" aria-label="Version history">
            <VersionHistory
              docId={doc.id}
              live={mode === "live"}
              onClose={() => setHistoryOpen(false)}
              beforeRestore={async () => {
                await saver.current?.flush();
              }}
              onRestored={async () => {
                const d = await fetchDoc(params.id);
                showServer(d);
                // Live: put the restored text into the shared doc so every open editor (and the server's copy) switches to it.
                if (modeRef.current === "live") editorRef.current?.commands.setContent(d.content ?? "");
                setConflictBy(undefined);
                saver.current?.resolve(d.updatedAt);
              }}
            />
          </aside>
        )}
      </main>
    </>
  );
}

function ShareControl({ doc, onChange }: { doc: FullDoc; onChange: (projectId: string) => void }) {
  const [projects, setProjects] = useState<{ id: string; title: string }[] | null>(null);
  useEffect(() => {
    fetch("/api/projects")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setProjects(d?.projects ?? []))
      .catch(() => setProjects([]));
  }, []);
  const value = doc.visibility === "PROJECT" ? doc.projectId ?? "" : "";
  const list = projects ?? (doc.project ? [doc.project] : []);
  return (
    <label className="flex items-center gap-1.5 text-xs">
      {doc.visibility === "PRIVATE" ? <Lock className="w-3.5 h-3.5 text-muted" strokeWidth={1.9} /> : <Users className="w-3.5 h-3.5 text-muted" strokeWidth={1.9} />}
      <span className="sr-only">Who can see this</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="bg-panel-2 border border-line rounded-lg px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-brass max-w-[16rem]"
      >
        <option value="">Private (only me)</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>
            Shared with {p.title}
          </option>
        ))}
      </select>
    </label>
  );
}

function VersionHistory({
  docId,
  live,
  onClose,
  beforeRestore,
  onRestored,
}: {
  docId: string;
  live: boolean;
  onClose: () => void;
  beforeRestore: () => Promise<void>;
  onRestored: () => Promise<void>;
}) {
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<(Version & { content: JSONContent }) | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const base = `/api/docs/${encodeURIComponent(docId)}/versions`;

  const load = useCallback(() => {
    fetch(base, { cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((d) => setVersions(d.versions ?? []))
      .catch(() => setError("Couldn't load the history."));
  }, [base]);
  useEffect(load, [load]);

  async function open(v: Version) {
    setConfirm(false);
    setError(null);
    const r = await fetch(`${base}/${encodeURIComponent(v.id)}`);
    if (!r.ok) return setError("Couldn't open that version.");
    setPreview((await r.json()).version);
  }

  async function restore() {
    if (!preview) return;
    setRestoring(true);
    setError(null);
    try {
      await beforeRestore();
      const r = await fetch(`${base}/${encodeURIComponent(preview.id)}/restore`, { method: "POST" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message ?? "Couldn't restore that version.");
      await onRestored();
      setPreview(null);
      setConfirm(false);
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't restore that version.");
    } finally {
      setRestoring(false);
    }
  }

  const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-medium">{preview ? "Version preview" : "Version history"}</h2>
        <button onClick={preview ? () => setPreview(null) : onClose} aria-label={preview ? "Back to the list" : "Close history"} className="text-muted hover:text-ink-text">
          <X className="w-4 h-4" strokeWidth={1.9} />
        </button>
      </div>
      {error && (
        <div role="alert" className="text-xs text-red-500 mb-2">
          {error}
        </div>
      )}

      {preview ? (
        <div>
          <div className="text-xs text-muted mb-2">
            {when(preview.createdAt)} · {preview.author.name ?? "Unknown"}
          </div>
          <div dir="auto" className="font-display text-lg mb-2">
            {preview.title}
          </div>
          <div className="rounded-xl border border-line p-3 max-h-[50vh] overflow-y-auto scroll-thin">
            {isBoardContent(preview.content) ? (
              <BoardEditor key={preview.id} content={preview.content} editable={false} height="45vh" />
            ) : (
              <RichTextEditor key={preview.id} content={preview.content} editable={false} />
            )}
          </div>
          {confirm ? (
            <div className="mt-3 text-xs space-y-2">
              <p>
                {live
                  ? "Replace the current text with this version? The editor changes right away for everyone editing now."
                  : "Replace the current text with this version? Anyone with the doc sees the change."}
              </p>
              <div className="flex gap-2">
                <button onClick={() => void restore()} disabled={restoring} className={cn(BTN, "bg-brass text-white disabled:opacity-60")}>
                  {restoring ? "Restoring..." : "Restore"}
                </button>
                <button onClick={() => setConfirm(false)} className={cn(BTN, "bg-panel-2")}>
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)} className={cn(BTN, "mt-3 bg-brass text-white")}>
              Restore this version
            </button>
          )}
        </div>
      ) : (
        <>
          {!versions && !error && <div className="text-xs text-muted">Loading...</div>}
          {versions && versions.length === 0 && <p className="text-xs text-muted">No earlier versions yet. A version is kept every few minutes while people edit.</p>}
          {versions && versions.length > 0 && (
            <ul className="space-y-1">
              {versions.map((v) => (
                <li key={v.id}>
                  <button onClick={() => void open(v)} className="w-full text-left rounded-lg px-2 py-1.5 hover:bg-panel-2">
                    <div className="text-xs font-medium">{when(v.createdAt)}</div>
                    <div className="text-[11px] text-muted truncate" dir="auto">
                      {v.author.name ?? "Unknown"} · {v.title}
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
