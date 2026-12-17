import { prisma } from "../src/lib/prisma.ts";
import { createDemoWorkspace, deleteDemoWorkspace } from "../src/lib/demo.ts";

const args = process.argv.slice(2);
const email = args.find((a) => !a.startsWith("--"))?.trim().toLowerCase();
const remove = args.includes("--delete");

if (!email) {
  console.error("Usage: node --import tsx scripts/seed-demo.mjs <user email> [--delete]");
  process.exit(1);
}

let host = "unknown";
try {
  host = new URL(process.env.DATABASE_URL ?? "").hostname;
} catch {
}
console.log(`Database host: ${host}`);

try {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) {
    console.error(`No user with email ${email}.`);
    process.exitCode = 1;
  } else if (remove) {
    const deleted = await deleteDemoWorkspace(user.id);
    console.log(deleted ? "Demo workspace deleted." : "This user has no demo workspace.");
  } else {
    const r = await createDemoWorkspace(user.id);
    console.log(r.created ? `Demo workspace created (${r.workspaceId}) and set as active.` : `Demo workspace already existed (${r.workspaceId}); set as active.`);
  }
} finally {
  await prisma.$disconnect();
}
