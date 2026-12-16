import assert from "node:assert/strict";
const results: string[] = []; let fails = 0;
async function check(name: string, fn: () => Promise<void> | void) { try { await fn(); results.push("PASS " + name); } catch (e: any) { fails++; results.push("FAIL " + name + " :: " + e.message); } }

(async () => {
  const { allowNullOptional, dropNulls } = require("@/lib/ai/tool-schema");
  const { VYRIS_TOOLS, runTool } = require("@/lib/ai/tools");
  const { normalizeActionInput } = require("@/lib/ai/actions");

  await check("get_tasks optional args accept null, enums included", () => {
    const t = VYRIS_TOOLS.find((x: any) => x.name === "get_tasks");
    const p = allowNullOptional(t.input_schema).properties;
    assert.deepEqual(p.projectId.type, ["string", "null"]);
    assert.deepEqual(p.dueBeforeISO.type, ["string", "null"]);
    assert.deepEqual(p.status.type, ["string", "null"]);
    assert.ok(p.status.enum.includes(null));
  });

  await check("every tool: optional fields nullable, required fields untouched, nested items too", () => {
    const walk = (schema: any, path: string) => {
      if (schema.items) walk(schema.items, path + "[]");
      if (!schema.properties) return;
      const req = new Set(schema.required ?? []);
      for (const [k, v] of Object.entries<any>(schema.properties)) {
        const types = Array.isArray(v.type) ? v.type : [v.type];
        if (req.has(k)) assert.ok(!types.includes("null"), `${path}.${k} is required and must stay non-null`);
        else assert.ok(types.includes("null"), `${path}.${k} should accept null`);
        if (v.enum && !req.has(k)) assert.ok(v.enum.includes(null), `${path}.${k} enum should allow null`);
        walk(v, `${path}.${k}`);
      }
    };
    for (const t of VYRIS_TOOLS) walk(allowNullOptional(t.input_schema), t.name);
  });

  await check("the original tool list is not mutated", () => {
    const t = VYRIS_TOOLS.find((x: any) => x.name === "get_tasks");
    assert.equal(t.input_schema.properties.projectId.type, "string");
  });

  await check("dropNulls removes null keys deeply and keeps other values", () => {
    assert.deepEqual(dropNulls({ a: null, b: "x", c: { d: null, e: 0 }, f: [{ g: null, h: false }] }), { b: "x", c: { e: 0 }, f: [{ h: false }] });
  });

  await check("get_tasks with null args runs with no null filters", async () => {
    const { prisma } = require("@/lib/prisma");
    let where: any = null;
    Object.defineProperty(prisma, "task", { configurable: true, value: { findMany: async (a: any) => { where = a.where; return []; } } });
    const out = await runTool("get_tasks", { status: null, projectId: null, dueBeforeISO: null }, { userId: "u1", workspaceId: "ws_test", teamId: null });
    assert.deepEqual(out, []);
    assert.equal(where.status, undefined); assert.equal(where.projectId, undefined); assert.equal(where.dueDate, undefined);
  });

  await check("write tools: null optional fields are dropped before approval", () => {
    const r = normalizeActionInput("update_risk_status", { riskId: "r1", status: null });
    assert.equal(r.ok, true); assert.equal("status" in r.input, false);
  });

  console.log(results.join("\n")); console.log(fails ? `tool-null-args-test: ${fails} FAILED` : "tool-null-args-test: all passed"); process.exit(fails ? 1 : 0);
})();
