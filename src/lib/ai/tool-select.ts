// src/lib/ai/tool-select.ts
//
// Send the model only the tools a request needs. Every tool schema costs
// tokens on every model call (about 3,500 for all of them), and the AI plan
// limits tokens per minute, so a smaller list means fewer "busy" errors.
// Safe by default: if nothing in the request points to a group, the model
// gets every tool, exactly as before.

const GROUPS: Record<string, { tools: string[]; words: RegExp }> = {
  tasks: {
    tools: ["plan_project_tasks", "assign_task", "get_team_members", "create_project"],
    words: /task|todo|to-do|plan|assign|project|team|deadline|due|overdue|blocked|مهم|مشروع|فريق/i,
  },
  strategy: {
    tools: ["get_objectives", "get_strategic_bets", "create_objective"],
    words: /goal|objective|okr|key result|bet|strateg|quarter|هدف|أهداف|استراتيج/i,
  },
  decisions: {
    tools: ["get_decisions", "create_decision", "add_decision_options", "set_decision_recommendation"],
    words: /decid|decision|option|choose|choice|trade-?off|قرار/i,
  },
  risks: {
    tools: ["get_risks", "get_risk_signals", "create_risk", "update_risk_status"],
    words: /risk|threat|danger|مخاطر|خطر/i,
  },
  contacts: {
    tools: ["search_contacts", "create_contact"],
    words: /contact|client|customer|person|people|who is|عميل|عملاء|جهة اتصال/i,
  },
  promises: {
    tools: ["get_commitments", "track_commitment", "complete_commitment"],
    words: /promis|commit|owe|follow[- ]?up|waiting on|client|وعد|التزام|متابعة/i,
  },
  email: {
    tools: ["get_recent_emails"],
    words: /e-?mail|inbox|mail|gmail|outlook|reply|replied|message|بريد|ايميل|إيميل|رسال/i,
  },
  calendar: {
    tools: ["get_upcoming_meetings"],
    words: /meeting|calendar|schedul|event|call|tomorrow|today|this week|اجتماع|موعد|تقويم|بكرة|غدا|اليوم/i,
  },
  docs: {
    tools: ["get_docs", "read_doc", "create_doc", "add_comment", "add_board_stickies"],
    words: /\bdoc|note|board|whiteboard|sticky|stickies|write|draft|summar|comment|report|ملاحظ|مستند|لوحة|تعليق|ملخص/i,
  },
  activity: {
    tools: ["get_activity"],
    words: /happen|activity|changed|this week|stand-?up|progress|who did|update|نشاط|حصل|تقدم/i,
  },
  automation: {
    tools: ["get_automation_rules"],
    words: /automat|rule|trigger|workflow|أتمتة|قاعدة/i,
  },
};

/** Always sent: what most requests touch. */
const CORE = ["get_projects", "get_tasks", "get_attention", "create_task", "update_task_status", "remember"];

/** Broad questions ("what should I focus on today?") need the overview tools too. */
const BROAD = /focus|priorit|today|overview|brief|summary|everything|what('?s| is) (up|next|urgent)|status|أولوي|ملخص|ركز/i;
const BROAD_GROUPS = ["promises", "calendar", "decisions", "risks", "email"];

/** The page the user is on pulls in that page's tools. */
const PAGE_GROUPS: [RegExp, string[]][] = [
  [/^\/?tasks/, ["tasks"]],
  [/^\/?projects/, ["tasks", "docs", "activity"]],
  [/^\/?strategy/, ["strategy"]],
  [/^\/?decisions/, ["decisions"]],
  [/^\/?risks/, ["risks"]],
  [/^\/?contacts/, ["contacts", "promises"]],
  [/^\/?inbox/, ["email", "promises", "contacts"]],
  [/^\/?(calendar|meetings)/, ["calendar"]],
  [/^\/?(documents|docs|boards)/, ["docs"]],
  [/^\/?activity/, ["activity"]],
  [/^\/?automation/, ["automation"]],
];

/**
 * Tool names for this turn. `texts` = the new message plus the previous user
 * message (so "go ahead" keeps the earlier request's tools). Returns null when
 * nothing matched: the caller then sends every tool.
 */
export function selectToolNames(texts: string[], page?: string | null): Set<string> | null {
  const text = texts.join("\n");
  const groups = new Set<string>();
  for (const [name, g] of Object.entries(GROUPS)) if (g.words.test(text)) groups.add(name);
  if (BROAD.test(text)) BROAD_GROUPS.forEach((g) => groups.add(g));
  const p = (page ?? "").toLowerCase();
  for (const [re, gs] of PAGE_GROUPS) if (re.test(p)) gs.forEach((g) => groups.add(g));
  if (groups.size === 0) return null;
  return new Set([...CORE, SEARCH_TOOL, ...[...groups].flatMap((g) => GROUPS[g].tools)]);
}

/** Cross-area search: sent with every normal request, but not given to bots (they stay inside their areas). */
export const SEARCH_TOOL = "search_workspace";

/** Keep the original order of the full tool list. */
export function pickTools<T extends { name: string }>(all: readonly T[], names: Set<string> | null): T[] {
  return names ? all.filter((t) => names.has(t.name)) : [...all];
}

export const TOOL_GROUP_NAMES = Object.keys(GROUPS);

/** Tools for a fixed set of areas (a Vyris Bot): the core tools plus those groups. Unknown names are ignored. */
export function toolNamesForAreas(areas: string[]): Set<string> {
  return new Set([...CORE, ...areas.filter((a) => a in GROUPS).flatMap((a) => GROUPS[a].tools)]);
}
export const CORE_TOOLS = CORE;
export const ALL_GROUPED_TOOLS = [...CORE, "search_workspace", ...Object.values(GROUPS).flatMap((g) => g.tools)];
