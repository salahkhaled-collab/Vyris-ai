import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getActiveWorkspace, levelForRole, workspaceMembers } from "@/lib/workspace";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // The team is the active workspace's members. A personal workspace has no team.
  const ws = await getActiveWorkspace(session.user.id);
  const me = { id: session.user.id, accessLevel: levelForRole(ws.role) };
  if (!ws.teamId) {
    return NextResponse.json({ members: [], hasTeam: false, me });
  }

  const members = (await workspaceMembers(ws.workspaceId)).map(({ id, name, email, image, accessLevel }) => ({
    id,
    name,
    email,
    image,
    accessLevel,
  }));
  return NextResponse.json({ members, hasTeam: true, me });
}
