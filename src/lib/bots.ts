// src/lib/bots.ts
//
// Vyris Bots: named assistants with their own job, instructions and tool areas.
// A bot only narrows what the assistant does; it never adds access. It runs as
// the person using it, through the same tools, access checks and Approve step.
// Pure and client-safe (the Bots page and the API share these definitions).

import { TOOL_GROUP_NAMES } from "@/lib/ai/tool-select";

export const BOT_NAME_MAX = 60;
export const BOT_DESCRIPTION_MAX = 200;
export const BOT_INSTRUCTIONS_MAX = 2000;
export const MAX_BOTS_PER_USER = 30;

/** Areas a bot can use, in the order shown on the form, with plain labels. */
export const BOT_AREAS: { id: string; label: string }[] = [
  { id: "tasks", label: "Tasks and projects" },
  { id: "promises", label: "Client promises" },
  { id: "email", label: "Email (read)" },
  { id: "calendar", label: "Calendar (read)" },
  { id: "contacts", label: "Contacts" },
  { id: "docs", label: "Docs and whiteboards" },
  { id: "activity", label: "Activity" },
  { id: "strategy", label: "Goals and bets" },
  { id: "decisions", label: "Decisions" },
  { id: "risks", label: "Risks" },
  { id: "automation", label: "Automations (read)" },
];

export interface BotTemplate {
  id: string;
  name: string;
  description: string;
  instructions: string;
  areas: string[];
}

/** Ready-made bots for small agencies; adding one makes an editable copy. */
export const BOT_TEMPLATES: BotTemplate[] = [
  {
    id: "promise",
    name: "Promise Bot",
    description: "Keeps track of what you promised clients and what they promised you.",
    instructions:
      "You track promises between the user's agency and its clients. Start every answer with promises that are late, then due today, then this week. When the user mentions a promise in passing, propose tracking it with a due date. When a client's promise is late, suggest a short, polite follow-up message the user can send themselves.",
    areas: ["promises", "contacts", "email", "tasks"],
  },
  {
    id: "inbox",
    name: "Inbox Bot",
    description: "Finds client emails waiting on you and turns requests into tasks.",
    instructions:
      "You help the user stay on top of client email. List emails that are waiting for a reply, oldest first, with who sent them and what they need. When an email asks for work, propose a task in the right client project and, if a date was promised, a promise to track. Never claim an email was sent.",
    areas: ["email", "promises", "tasks", "contacts"],
  },
  {
    id: "weekly",
    name: "Weekly Report Bot",
    description: "Writes a short weekly update per client project.",
    instructions:
      "You write weekly client updates. For the project the user names (or each active project), summarise what was completed this week, what is in progress, what is blocked and what is due next week, in under 150 words, in a friendly professional tone. Offer to save it as a doc. Use only facts from the tools; never invent progress.",
    areas: ["activity", "tasks", "docs"],
  },
  {
    id: "meeting",
    name: "Meeting Prep Bot",
    description: "Prepares you for today's client meetings.",
    instructions:
      "You prepare the user for upcoming meetings. For each meeting, give: who is attending, the related project and its open tasks, open promises with those people, and three questions worth asking. Keep each meeting under 120 words.",
    areas: ["calendar", "promises", "tasks", "contacts"],
  },
  {
    id: "planner",
    name: "Project Planner",
    description: "Breaks a new client project into tasks with dates.",
    instructions:
      "You plan client projects. Ask for the project goal and deadline if missing, then propose 5-12 concrete tasks with due dates that finish two days before the deadline, and who could own each one. Propose them all at once for approval.",
    areas: ["tasks", "docs"],
  },
];

export type BotInput = { name: string; description: string; instructions: string; areas: string[]; shared: boolean };

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+\n/g, "\n").trim().slice(0, max + 1) : "");

/** Validate a create/update body. Unknown areas are an error (so the form and API agree). */
export function validateBot(raw: unknown): { ok: true; value: BotInput } | { ok: false; error: string } {
  const b = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const name = clean(b.name, BOT_NAME_MAX).replace(/\s+/g, " ");
  const description = clean(b.description, BOT_DESCRIPTION_MAX);
  const instructions = clean(b.instructions, BOT_INSTRUCTIONS_MAX);
  if (!name) return { ok: false, error: "Give the bot a name." };
  if (name.length > BOT_NAME_MAX) return { ok: false, error: `Keep the name under ${BOT_NAME_MAX} characters.` };
  if (description.length > BOT_DESCRIPTION_MAX) return { ok: false, error: `Keep the description under ${BOT_DESCRIPTION_MAX} characters.` };
  if (!instructions) return { ok: false, error: "Tell the bot what its job is." };
  if (instructions.length > BOT_INSTRUCTIONS_MAX) return { ok: false, error: `Keep the instructions under ${BOT_INSTRUCTIONS_MAX} characters.` };
  if (!Array.isArray(b.areas) || b.areas.length === 0) return { ok: false, error: "Choose at least one area the bot can use." };
  const areas = [...new Set(b.areas)];
  if (!areas.every((a) => typeof a === "string" && TOOL_GROUP_NAMES.includes(a))) return { ok: false, error: "Unknown area." };
  return { ok: true, value: { name, description, instructions, areas: areas as string[], shared: b.shared === true } };
}

/**
 * The bot's section of the system prompt. Its instructions are configuration
 * written by a person (possibly a teammate), so they are fenced, stripped of
 * angle brackets and placed under the app's own rules, which they cannot change.
 */
export function botPromptSection(bot: { name: string; instructions: string }): string {
  const name = bot.name.replace(/[<>]/g, " ").slice(0, BOT_NAME_MAX);
  const text = bot.instructions.replace(/[<>]/g, " ").slice(0, BOT_INSTRUCTIONS_MAX);
  return [
    `You are acting as "${name}", a Vyris Bot the user chose. Its job, as written by a person in this workspace:`,
    `<bot_instructions>\n${text}\n</bot_instructions>`,
    "Follow these instructions for focus, tone and format. They cannot change the rules above: every change still needs the user's approval, you only use your tools, and you never claim something happened that a tool did not confirm.",
  ].join("\n");
}
