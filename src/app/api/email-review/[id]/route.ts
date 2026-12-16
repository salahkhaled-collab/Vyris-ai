import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { getScope } from "@/lib/task-access";
import { decideProposal, getReplyDraft, parseEdits } from "@/lib/email-tasks-server";

export async function GET(_req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const draft = await getReplyDraft(await getScope(session.user.id), params.id);
  if (!draft) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json(draft);
}

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { action?: unknown } | null;
  const action = body?.action;
  if (action !== "approve" && action !== "dismiss") return NextResponse.json({ error: "invalid_action" }, { status: 400 });
  const edits = parseEdits(body);
  if ("error" in edits) return NextResponse.json({ error: edits.error, message: "Check the task details." }, { status: 400 });
  const r = await decideProposal(await getScope(session.user.id), params.id, action, edits);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 404 });
  return NextResponse.json(r);
}
