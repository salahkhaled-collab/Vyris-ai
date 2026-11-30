import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth-options";
import { prisma } from "@/lib/prisma";
import { getActiveWorkspace, workspaceMembersWhere } from "@/lib/workspace";
import { sendEmail, teamMessageEmailHtml } from "@/lib/email";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // The team is the active workspace (null in a personal workspace).
  const ws = await getActiveWorkspace(session.user.id);
  const user = { teamId: ws.teamId };

  if (!user?.teamId) {
    return NextResponse.json({ members: [], messages: [] });
  }

  const members = await prisma.user.findMany({
    where: workspaceMembersWhere(ws.workspaceId),
    select: { id: true, name: true, email: true, image: true },
  });

  // Team-wide posts plus direct messages this user sent or received; other
  // members' direct messages stay private. Latest 200, shown oldest first.
  const recent = await prisma.teamMessage.findMany({
    where: {
      teamId: user.teamId,
      OR: [{ recipientId: null }, { authorId: session.user.id }, { recipientId: session.user.id }],
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      content: true,
      channel: true,
      createdAt: true,
      authorId: true,
      recipientId: true,
    },
  });

  const messages = recent.reverse();
  return NextResponse.json({ members, messages, teamId: user.teamId });
}

interface SendMessageBody {
  content: string;
  channel: "message" | "email";
  recipientId: string;
}

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  // The team is the active workspace (null in a personal workspace).
  const ws = await getActiveWorkspace(session.user.id);
  const user = { teamId: ws.teamId };

  if (!user?.teamId) {
    return NextResponse.json({ error: "no_team" }, { status: 400 });
  }

  let body: SendMessageBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  }

  if (!body.content?.trim() || !body.recipientId) {
    return NextResponse.json({ error: "missing_fields" }, { status: 400 });
  }

  // Only allow sending to someone actually on the same team — prevents
  // using this endpoint to email arbitrary userIds.
  const recipient = await prisma.user.findFirst({
    where: { id: body.recipientId, ...workspaceMembersWhere(ws.workspaceId) },
    select: { id: true, name: true, email: true },
  });
  if (!recipient) {
    return NextResponse.json({ error: "recipient_not_in_team" }, { status: 400 });
  }

  const message = await prisma.teamMessage.create({
    data: {
      content: body.content.trim(),
      channel: body.channel === "email" ? "email" : "message",
      teamId: user.teamId,
      authorId: session.user.id,
      recipientId: body.recipientId,
    },
  });

  let emailResult: { sent: boolean; reason?: string } | null = null;

  if (body.channel === "email") {
    if (!recipient.email) {
      emailResult = { sent: false, reason: "Recipient has no email on file." };
    } else {
      emailResult = await sendEmail({
        to: recipient.email,
        subject: `Message from ${session.user.name ?? "a teammate"} on Vyris`,
        html: teamMessageEmailHtml({
          senderName: session.user.name ?? "A teammate",
          content: body.content.trim(),
        }),
      });
    }
  }

  return NextResponse.json({
    ...message,
    emailSent: emailResult?.sent ?? null,
    emailError: emailResult?.sent === false ? emailResult.reason : null,
  });
}
