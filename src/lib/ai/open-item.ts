// src/lib/ai/open-item.ts
// What the user has open (a project space or a doc), so "this project" and
// "this doc" mean something. Loaded on the server with the normal access rules;
// the browser only sends its URL path, never the item itself.
import { prisma } from "@/lib/prisma";
import { scopeFilter, type Scope } from "@/lib/ai/scope";
import { docAccessWhere } from "@/lib/docs";

/** Kind and id from an app path, e.g. /projects/abc/space or /docs/xyz. Pure. */
export function openItemFromPath(path: string | null | undefined): { kind: "project" | "doc"; id: string } | null {
  if (!path) return null;
  const m = /^\/(projects|docs)\/([A-Za-z0-9_-]{5,64})(\/|$)/.exec(path);
  if (!m) return null;
  return { kind: m[1] === "projects" ? "project" : "doc", id: m[2] };
}

/** One line for the system prompt, or null when nothing (visible) is open. */
export async function describeOpenItem(scope: Scope, path: string | null | undefined): Promise<string | null> {
  const item = openItemFromPath(path);
  if (!item) return null;
  const clean = (t: string) => t.replace(/[<>\r\n]/g, " ").slice(0, 120);
  if (item.kind === "project") {
    const p = await prisma.project.findFirst({ where: { id: item.id, ...scopeFilter(scope) }, select: { id: true, title: true } });
    return p ? `The user has the project "${clean(p.title)}" open (projectId ${p.id}). "This project" means this one.` : null;
  }
  const d = await prisma.doc.findFirst({ where: { id: item.id, ...docAccessWhere(scope) }, select: { id: true, title: true, kind: true } });
  if (!d) return null;
  const what = d.kind === "BOARD" ? "whiteboard" : d.kind === "NOTE" ? "note" : "doc";
  return `The user has the ${what} "${clean(d.title)}" open (docId ${d.id}). "This ${what}" means this one; read it with read_doc when needed.`;
}
