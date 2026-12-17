import type { TaskPriority, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { setActiveWorkspaceTx } from "@/lib/workspace";

export const DEMO_WORKSPACE_NAME = "Demo workspace (sample data)";
export const DEMO_PROVIDER = "demo";

const DAY = 86_400_000;

function dayAt(now: Date, offset: number): Date {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return new Date(d.getTime() + offset * DAY);
}

type ProjectKey = "store" | "freelance" | "agency";

export interface DemoData {
  projects: { key: ProjectKey; title: string; description: string }[];
  contacts: { name: string; email: string; company: string; role: string; tag: string; notes: string }[];
  tasks: { project: ProjectKey; title: string; status: TaskStatus; priority: TaskPriority; dueDate: Date | null }[];
  emails: {
    key: string;
    fromName: string;
    fromEmail: string;
    subject: string;
    snippet: string;
    receivedAt: Date;
    tasks: { title: string; project: ProjectKey; priority: TaskPriority; dueDate: Date | null }[];
    reply: string | null;
  }[];
}

export function demoData(now: Date): DemoData {
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000);
  return {
    projects: [
      { key: "store", title: "Nile Home Goods (online store)", description: "Sample ecommerce store: orders, suppliers and restocks." },
      { key: "freelance", title: "Bright Dental website (client)", description: "Sample freelance client: website updates and monthly care plan." },
      { key: "agency", title: "Harbor Coffee launch (agency client)", description: "Sample agency project: launch campaign, shoot and social posts." },
    ],
    contacts: [
      { name: "Dr. Omar Nabil", email: "omar@example.com", company: "Bright Dental", role: "Owner", tag: "Client", notes: "Sample client. Prefers short updates on WhatsApp-style bullet points." },
      { name: "Lina Farouk", email: "lina@example.com", company: "Harbor Coffee", role: "Marketing lead", tag: "Client", notes: "Sample client. Approves all launch assets." },
      { name: "Delta Textiles orders", email: "orders@example.com", company: "Delta Textiles", role: "Supplier", tag: "Partner", notes: "Sample supplier for Nile Home Goods." },
    ],
    tasks: [
      { project: "store", title: "Reply to 3 customers asking about delivery times", status: "TODO", priority: "HIGH", dueDate: dayAt(now, -1) },
      { project: "store", title: "Update shipping banner for the holiday cut-off", status: "IN_PROGRESS", priority: "MEDIUM", dueDate: dayAt(now, 0) },
      { project: "store", title: "Check stock of linen throws before the weekend sale", status: "TODO", priority: "MEDIUM", dueDate: dayAt(now, 2) },
      { project: "freelance", title: "Send Bright Dental the December invoice", status: "TODO", priority: "HIGH", dueDate: dayAt(now, 0) },
      { project: "freelance", title: "Fix contact form on the booking page", status: "BLOCKED", priority: "MEDIUM", dueDate: dayAt(now, 3) },
      { project: "agency", title: "Share moodboard v2 with Harbor Coffee", status: "DONE", priority: "MEDIUM", dueDate: dayAt(now, -3) },
      { project: "agency", title: "Draft launch week social posts", status: "TODO", priority: "MEDIUM", dueDate: dayAt(now, 5) },
    ],
    emails: [
      {
        key: "order",
        fromName: "Sara Ahmed",
        fromEmail: "sara@example.com",
        subject: "Order #4821 arrived damaged",
        snippet: "Customer says two of the four mugs in order #4821 arrived broken and asks for a replacement before Saturday.",
        receivedAt: ago(2),
        tasks: [{ title: "Send replacement mugs for order #4821", project: "store", priority: "HIGH", dueDate: dayAt(now, 1) }],
        reply:
          "Hi Sara,\n\nI'm so sorry the mugs arrived broken. I've arranged two replacements for order #4821 and they'll ship tomorrow, so they should reach you before Saturday. No need to send the broken ones back.\n\nThanks for letting us know,\nNile Home Goods",
      },
      {
        key: "supplier",
        fromName: "Delta Textiles",
        fromEmail: "orders@example.com",
        subject: "Restock: 200 linen throws ready Friday",
        snippet: "Supplier can deliver 200 linen throws on Friday and needs a delivery slot confirmed by Thursday noon.",
        receivedAt: ago(5),
        tasks: [{ title: "Confirm Friday delivery slot with Delta Textiles", project: "store", priority: "MEDIUM", dueDate: dayAt(now, 2) }],
        reply: null,
      },
      {
        key: "dental",
        fromName: "Dr. Omar Nabil",
        fromEmail: "omar@example.com",
        subject: "Homepage changes before Monday",
        snippet: "Client wants the new opening hours and a 'Book online' button on the homepage before Monday.",
        receivedAt: ago(20),
        tasks: [
          { title: "Update Bright Dental opening hours on the homepage", project: "freelance", priority: "HIGH", dueDate: dayAt(now, 3) },
          { title: "Add 'Book online' button to the Bright Dental homepage", project: "freelance", priority: "MEDIUM", dueDate: dayAt(now, 3) },
        ],
        reply:
          "Hi Dr. Nabil,\n\nThanks, got it. I'll update the opening hours and add the 'Book online' button, and send you a preview link by Friday so everything is live before Monday.\n\nBest regards",
      },
      {
        key: "coffee",
        fromName: "Lina Farouk",
        fromEmail: "lina@example.com",
        subject: "Can we move the launch shoot to Thursday?",
        snippet: "Client asks to move the product shoot from Wednesday to Thursday morning and wants the final shot list.",
        receivedAt: ago(26),
        tasks: [
          { title: "Rebook the photographer for Thursday morning", project: "agency", priority: "HIGH", dueDate: dayAt(now, 1) },
          { title: "Send Harbor Coffee the final shot list", project: "agency", priority: "MEDIUM", dueDate: dayAt(now, 1) },
        ],
        reply:
          "Hi Lina,\n\nThursday morning works. I'm rebooking the photographer now and will send the final shot list by tomorrow.\n\nBest,\nThe studio team",
      },
    ],
  };
}

export async function findDemoWorkspace(userId: string): Promise<string | null> {
  const owned = await prisma.workspaceMember.findMany({ where: { userId, role: "OWNER" }, select: { workspaceId: true } });
  if (owned.length === 0) return null;
  const ws = await prisma.workspace.findFirst({
    where: { id: { in: owned.map((m) => m.workspaceId) }, isDemo: true },
    select: { id: true },
  });
  return ws?.id ?? null;
}

export async function isDemoWorkspace(workspaceId: string): Promise<boolean> {
  const ws = await prisma.workspace.findUnique({ where: { id: workspaceId }, select: { isDemo: true } });
  return ws?.isDemo === true;
}

export async function createDemoWorkspace(userId: string, now = new Date()): Promise<{ workspaceId: string; created: boolean }> {
  const existing = await findDemoWorkspace(userId);
  if (existing) {
    await prisma.$transaction((tx) => setActiveWorkspaceTx(tx, userId, existing));
    return { workspaceId: existing, created: false };
  }
  const data = demoData(now);
  const workspaceId = await prisma.$transaction(
    async (tx) => {
      const team = await tx.team.create({ data: { name: DEMO_WORKSPACE_NAME }, select: { id: true } });
      const ws = await tx.workspace.create({
        data: { name: DEMO_WORKSPACE_NAME, mode: "WORK", isTeam: false, isDemo: true, teamId: team.id },
        select: { id: true },
      });
      await tx.workspaceMember.create({ data: { workspaceId: ws.id, userId, role: "OWNER" } });

      const projectIds = {} as Record<ProjectKey, string>;
      for (const p of data.projects) {
        const row = await tx.project.create({
          data: { title: p.title, description: p.description, status: "ACTIVE", ownerId: userId, workspaceId: ws.id },
          select: { id: true },
        });
        projectIds[p.key] = row.id;
      }
      await tx.contact.createMany({ data: data.contacts.map((c) => ({ ...c, ownerId: userId, workspaceId: ws.id })) });
      await tx.task.createMany({
        data: data.tasks.map((t) => ({
          title: t.title,
          status: t.status,
          priority: t.priority,
          dueDate: t.dueDate,
          completedAt: t.status === "DONE" ? now : null,
          projectId: projectIds[t.project],
          ownerId: userId,
        })),
      });

      let proposed = 0;
      for (const e of data.emails) {
        const item = await tx.emailScanItem.create({
          data: {
            userId,
            workspaceId: ws.id,
            provider: DEMO_PROVIDER,
            messageId: `demo-${ws.id}-${e.key}`,
            threadId: `demo-${ws.id}-${e.key}`,
            subject: e.subject,
            fromName: e.fromName,
            fromEmail: e.fromEmail,
            snippet: e.snippet,
            receivedAt: e.receivedAt,
            replyTo: e.reply ? e.fromEmail : null,
            replySubject: e.reply ? `Re: ${e.subject}` : null,
          },
          select: { id: true },
        });
        const rows = [
          ...e.tasks.map((t) => ({
            itemId: item.id,
            kind: "task",
            title: t.title,
            detail: `From ${e.fromName} (${e.subject}): ${e.snippet}`,
            dueDate: t.dueDate,
            priority: t.priority,
            projectId: projectIds[t.project],
          })),
          ...(e.reply ? [{ itemId: item.id, kind: "reply", title: `Reply to ${e.fromName}`, detail: e.reply }] : []),
        ];
        await tx.emailProposal.createMany({ data: rows });
        proposed += rows.length;
      }

      await tx.notification.create({
        data: {
          userId,
          workspaceId: ws.id,
          kind: "review",
          title: `${proposed} suggestions from your sample email`,
          body: `Sample data: ${proposed} suggestions wait in Review. Approve one to see how Vyris creates a task linked to the email.`,
          link: "/review",
        },
      });

      await setActiveWorkspaceTx(tx, userId, ws.id);
      return ws.id;
    },
    { maxWait: 10_000, timeout: 30_000 }
  );
  return { workspaceId, created: true };
}

export async function deleteDemoWorkspace(userId: string): Promise<boolean> {
  const id = await findDemoWorkspace(userId);
  if (!id) return false;
  await prisma.$transaction(
    async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { activeWorkspaceId: true } });
      if (!user?.activeWorkspaceId || user.activeWorkspaceId === id) {
        const other = await tx.workspaceMember.findFirst({
          where: { userId, workspaceId: { not: id } },
          orderBy: { joinedAt: "asc" },
          select: { workspaceId: true },
        });
        if (other) await setActiveWorkspaceTx(tx, userId, other.workspaceId);
        else await tx.user.update({ where: { id: userId }, data: { activeWorkspaceId: null, teamId: null } });
      }
      const where = { workspaceId: id };
      await tx.project.deleteMany({ where });
      await tx.contact.deleteMany({ where });
      await tx.decision.deleteMany({ where });
      await tx.objective.deleteMany({ where });
      await tx.strategicBet.deleteMany({ where });
      await tx.risk.deleteMany({ where });
      await tx.automationRule.deleteMany({ where });
      await tx.document.deleteMany({ where });
      await tx.aiConversation.deleteMany({ where });
      await tx.memory.deleteMany({ where });
      await tx.commitment.deleteMany({ where });
      await tx.notification.deleteMany({ where });
      const ws = await tx.workspace.delete({ where: { id }, select: { teamId: true } });
      await tx.team.deleteMany({ where: { id: ws.teamId } });
    },
    { maxWait: 10_000, timeout: 30_000 }
  );
  return true;
}
