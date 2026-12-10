import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getScope, taskAccessWhere } from "@/lib/task-access";
import { scopeFilter } from "@/lib/ai/scope";
import { docAccessWhere } from "@/lib/docs";
import { ownWhere } from "@/lib/study-server";
import { SEARCH_TAKE, normalizeSearchQuery, type SearchHit } from "@/lib/search";

export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const q = normalizeSearchQuery(req.nextUrl.searchParams.get("q"));
  if (!q) return NextResponse.json({ hits: [] });

  const scope = await getScope(session.user.id);
  const has = { contains: q, mode: "insensitive" as const };
  const since = new Date(Date.now() - 30 * 86_400_000);

  const [projects, tasks, docs, contacts, decisions, assignments] = await Promise.all([
    prisma.project.findMany({
      where: { ...scopeFilter(scope), title: has },
      select: { id: true, title: true },
      orderBy: { updatedAt: "desc" },
      take: SEARCH_TAKE,
    }),
    prisma.task.findMany({
      where: { ...taskAccessWhere(scope), title: has },
      select: { id: true, title: true, project: { select: { title: true } } },
      orderBy: { updatedAt: "desc" },
      take: SEARCH_TAKE,
    }),
    prisma.doc.findMany({
      where: { AND: [docAccessWhere(scope), { title: has }] },
      select: { id: true, title: true, kind: true },
      orderBy: { updatedAt: "desc" },
      take: SEARCH_TAKE * 2,
    }),
    prisma.contact.findMany({
      where: { ...scopeFilter(scope), name: has },
      select: { id: true, name: true, company: true },
      orderBy: { name: "asc" },
      take: SEARCH_TAKE,
    }),
    prisma.decision.findMany({
      where: { ...scopeFilter(scope), title: has },
      select: { id: true, title: true, status: true },
      orderBy: { createdAt: "desc" },
      take: SEARCH_TAKE,
    }),
    prisma.assignment.findMany({
      where: { ...ownWhere(scope), title: has, OR: [{ doneAt: null }, { doneAt: { gte: since } }] },
      select: { id: true, title: true, course: { select: { name: true } } },
      orderBy: { dueAt: "asc" },
      take: SEARCH_TAKE,
    }),
  ]);

  const hits: SearchHit[] = [
    ...projects.map((p) => ({ id: p.id, title: p.title, href: `/projects#project-${encodeURIComponent(p.id)}`, group: "Projects" as const })),
    ...tasks.map((t) => ({ id: t.id, title: t.title, href: `/tasks?task=${t.id}`, group: "Tasks" as const, sub: t.project?.title ?? null })),
    ...docs.map((d) => ({ id: d.id, title: d.title, href: `/docs/${d.id}`, group: d.kind === "BOARD" ? ("Whiteboards" as const) : ("Docs" as const) })),
    ...contacts.map((c) => ({ id: c.id, title: c.name, href: "/contacts", group: "Contacts" as const, sub: c.company })),
    ...decisions.map((d) => ({ id: d.id, title: d.title, href: "/decisions", group: "Decisions" as const, sub: d.status === "OPEN" ? "Open" : null })),
    ...assignments.map((a) => ({ id: a.id, title: a.title, href: "/study", group: "Assignments" as const, sub: a.course?.name ?? null })),
  ];
  return NextResponse.json({ hits });
}
