import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { canChangeLevel, canRemove, type Person } from "@/lib/team-rules";
import { getActiveWorkspace, removeFromWorkspace, workspaceMembers } from "@/lib/workspace";

/**
 * The caller, the target and everyone in the caller's active team workspace,
 * or null if the target isn't in it. Levels are the roles in THIS workspace.
 */
async function load(callerId: string, targetId: string) {
  const ws = await getActiveWorkspace(callerId);
  if (!ws.teamId) return null;
  const team = await workspaceMembers(ws.workspaceId);
  const actor = team.find((p) => p.id === callerId);
  const target = team.find((p) => p.id === targetId);
  if (!actor || !target) return null;
  const asPerson = (p: { id: string; accessLevel: "ADMIN" | "MEMBER" }): Person => ({ id: p.id, accessLevel: p.accessLevel });
  return {
    workspaceId: ws.workspaceId,
    actor: asPerson(actor),
    actorRole: actor.role,
    target: { ...asPerson(target), role: target.role },
    team: team.map(asPerson),
  };
}

/** PATCH { accessLevel }: an admin changes a teammate's access. */
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { accessLevel?: unknown } | null;
  const next = body?.accessLevel;
  if (next !== "ADMIN" && next !== "MEMBER") {
    return NextResponse.json({ error: "invalid_access_level", message: "Choose Admin or Member." }, { status: 400 });
  }
  const ctx = await load(session.user.id, params.id);
  if (!ctx) return NextResponse.json({ error: "not_found", message: "That person isn't on your team." }, { status: 404 });
  const verdict = canChangeLevel(ctx.actor, ctx.target, next, ctx.team);
  if (!verdict.ok) return NextResponse.json({ error: "not_allowed", message: verdict.message }, { status: verdict.status });
  if (ctx.target.role === "OWNER" && next === "MEMBER" && ctx.actorRole !== "OWNER") {
    return NextResponse.json({ error: "not_allowed", message: "Only the owner can change the owner's access." }, { status: 403 });
  }

  // The owner stays owner when made "admin"; anyone made "member" becomes a member.
  const role = next === "MEMBER" ? "MEMBER" : ctx.target.role === "OWNER" ? "OWNER" : "ADMIN";
  await prisma.$transaction([
    prisma.workspaceMember.update({
      where: { workspaceId_userId: { workspaceId: ctx.workspaceId, userId: params.id } },
      data: { role },
    }),
    // Keep the cached level right for anyone who has this workspace open.
    prisma.user.updateMany({
      where: { id: params.id, activeWorkspaceId: ctx.workspaceId },
      data: { accessLevel: next },
    }),
  ]);
  return NextResponse.json({ ok: true, accessLevel: next });
}

/**
 * DELETE: an admin removes a teammate, or anyone leaves (their own id).
 * The person goes back to their personal workspace, taking their private
 * records with them. Records they shared stay with the team; tasks they were
 * assigned in other people's work are unassigned.
 */
export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const ctx = await load(session.user.id, params.id);
  if (!ctx) return NextResponse.json({ error: "not_found", message: "That person isn't on your team." }, { status: 404 });
  const verdict = canRemove(ctx.actor, ctx.target, ctx.team);
  if (!verdict.ok) return NextResponse.json({ error: "not_allowed", message: verdict.message }, { status: verdict.status });

  await removeFromWorkspace(ctx.workspaceId, params.id);
  return NextResponse.json({ ok: true, left: params.id === session.user.id });
}
