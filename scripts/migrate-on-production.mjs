import { spawnSync } from "node:child_process";

if (process.env.RUN_MIGRATIONS !== "1") {
  console.log("[migrate] RUN_MIGRATIONS is not 1: skipping migrations");
  process.exit(0);
}

console.log("[migrate] RUN_MIGRATIONS=1: running prisma migrate deploy");
const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});

if (result.status !== 0) {
  console.error("[migrate] prisma migrate deploy failed; aborting build");
}
process.exit(result.status ?? 1);
