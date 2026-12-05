// lib/comments.ts
//
// Pure checks for comments (ADR 0003), so bad input is a 400, never a crash.

export const COMMENT_MAX = 4000;
export const MAX_MENTIONS = 20;
export const COMMENT_TARGETS = ["TASK", "PROJECT", "DOC"] as const;
export type CommentTargetKind = (typeof COMMENT_TARGETS)[number];

type Err = { error: string; message: string };

/** What the API returns for each comment. */
export const commentSelect = {
  id: true,
  body: true,
  mentions: true,
  createdAt: true,
  editedAt: true,
  author: { select: { id: true, name: true } },
} as const;

export function isCommentTarget(v: unknown): v is CommentTargetKind {
  return COMMENT_TARGETS.includes(v as CommentTargetKind);
}

/** Trimmed body of 1..COMMENT_MAX characters. */
export function parseCommentBody(v: unknown): string | Err {
  const body = typeof v === "string" ? v.trim() : "";
  if (!body) return { error: "missing_body", message: "Write something first." };
  if (body.length > COMMENT_MAX) return { error: "body_too_long", message: `Keep comments under ${COMMENT_MAX} characters.` };
  return body;
}

export function parseCommentCreate(
  b: unknown
): { targetKind: CommentTargetKind; targetId: string; body: string; mentions: string[] } | Err {
  const o = (typeof b === "object" && b !== null ? b : {}) as Record<string, unknown>;
  if (!isCommentTarget(o.targetKind)) return { error: "invalid_target", message: "Comment on a task, a project or a doc." };
  if (typeof o.targetId !== "string" || !o.targetId || o.targetId.length > 100) {
    return { error: "invalid_target", message: "Comment on a task, a project or a doc." };
  }
  const body = parseCommentBody(o.body);
  if (typeof body !== "string") return body;
  const raw = Array.isArray(o.mentions) ? o.mentions : [];
  const mentions = [...new Set(raw.filter((m): m is string => typeof m === "string" && m.length > 0 && m.length <= 100))];
  return { targetKind: o.targetKind, targetId: o.targetId, body, mentions: mentions.slice(0, MAX_MENTIONS) };
}

/** Keep only mentioned ids that are members of the active workspace, in the order given. */
export function filterMentions(mentions: string[], memberIds: Iterable<string>): string[] {
  const ok = new Set(memberIds);
  return mentions.filter((id) => ok.has(id));
}
