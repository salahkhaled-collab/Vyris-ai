"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { COMMENT_MAX } from "@/lib/comments";
import { AI_ACTION_EVENT } from "@/components/ai/PendingActions";

interface Comment {
  id: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  author: { id: string; name: string | null };
}
interface Member {
  id: string;
  name: string | null;
  email: string | null;
}

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Comments on a task, project or doc (ADR 0003), with @mentions of workspace members. */
export function Comments({ targetKind, targetId }: { targetKind: "TASK" | "PROJECT" | "DOC"; targetId: string }) {
  const [comments, setComments] = useState<Comment[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [meId, setMeId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [mentioned, setMentioned] = useState<Member[]>([]);
  const [query, setQuery] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/comments?targetKind=${targetKind}&targetId=${encodeURIComponent(targetId)}`);
    if (res.ok) setComments((await res.json()).comments);
  }, [targetKind, targetId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A comment the assistant posted (after Approve) shows up without a reload.
  useEffect(() => {
    const onAction = (e: Event) => {
      if ((e as CustomEvent<{ tool?: string }>).detail?.tool === "add_comment") void load();
    };
    window.addEventListener(AI_ACTION_EVENT, onAction);
    return () => window.removeEventListener(AI_ACTION_EVENT, onAction);
  }, [load]);

  useEffect(() => {
    fetch("/api/team/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        setMembers(d.members ?? []);
        setMeId(d.me?.id ?? null);
      })
      .catch(() => {});
  }, []);

  const label = (m: Member) => m.name || m.email || "Unnamed";

  function onChange(value: string) {
    setDraft(value);
    // An "@word" right before the caret opens the picker.
    const caret = box.current?.selectionStart ?? value.length;
    const m = /(^|\s)@([^\s@]*)$/.exec(value.slice(0, caret));
    setQuery(m && members.length ? m[2].toLowerCase() : null);
  }

  function pick(m: Member) {
    const el = box.current;
    const caret = el?.selectionStart ?? draft.length;
    const before = draft.slice(0, caret).replace(/@([^\s@]*)$/, `@${label(m)} `);
    setDraft(before + draft.slice(caret));
    setMentioned((prev) => (prev.some((p) => p.id === m.id) ? prev : [...prev, m]));
    setQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  }

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      // Only mentions whose "@Name" is still in the text.
      const mentions = mentioned.filter((m) => body.includes(`@${label(m)}`)).map((m) => m.id);
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetKind, targetId, body, mentions }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.message || "Couldn't post that comment.");
      setComments((prev) => [...prev, data.comment]);
      setDraft("");
      setMentioned([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't post that comment.");
    } finally {
      setSending(false);
    }
  }

  async function remove(id: string) {
    const previous = comments;
    setComments((prev) => prev.filter((c) => c.id !== id));
    const res = await fetch(`/api/comments/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) setComments(previous);
  }

  const matches = query === null ? [] : members.filter((m) => label(m).toLowerCase().includes(query)).slice(0, 6);

  return (
    <div className="space-y-3">
      {comments.length === 0 && <div className="text-xs text-muted">No comments yet.</div>}
      <ul className="space-y-3">
        {comments.map((c) => (
          <li key={c.id} className="group">
            <div className="flex items-center gap-2 text-[11px] text-muted">
              <span className="text-ink-text font-medium">{c.author.name || "Someone"}</span>
              <span>{when(c.createdAt)}</span>
              {c.editedAt && <span>(edited)</span>}
              {c.author.id === meId && (
                <button
                  onClick={() => void remove(c.id)}
                  className="ml-auto text-muted hover:text-signal/80 transition-colors"
                  aria-label="Delete comment"
                >
                  <Trash2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              )}
            </div>
            <p dir="auto" className="text-sm whitespace-pre-wrap break-words mt-0.5">
              {c.body}
            </p>
          </li>
        ))}
      </ul>

      <div className="relative">
        <textarea
          ref={box}
          dir="auto"
          value={draft}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              void send();
            }
            if (e.key === "Escape") setQuery(null);
          }}
          maxLength={COMMENT_MAX}
          rows={3}
          aria-label="Write a comment"
          placeholder={members.length ? "Write a comment. Type @ to mention someone." : "Write a comment."}
          className="w-full bg-panel-2 border border-line rounded-lg px-3 py-2 text-sm placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brass resize-none"
        />
        {matches.length > 0 && (
          <ul
            role="listbox"
            aria-label="Mention someone"
            className="absolute left-0 bottom-full mb-1 z-10 w-56 bg-panel border border-line rounded-xl py-1 shadow-lg"
          >
            {matches.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(m)}
                  className="w-full text-left px-3 py-1.5 text-sm hover:bg-panel-2 focus:bg-panel-2 focus:outline-none"
                >
                  {label(m)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {error && (
        <div className="text-xs text-red-500" role="alert">
          {error}
        </div>
      )}
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-muted">Ctrl+Enter to send</span>
        <button
          onClick={() => void send()}
          disabled={!draft.trim() || sending}
          className="px-4 py-1.5 rounded-lg text-xs font-medium bg-brass text-white disabled:opacity-50"
        >
          Comment
        </button>
      </div>
    </div>
  );
}
