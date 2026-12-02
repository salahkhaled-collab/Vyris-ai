// src/lib/onboarding.ts
//
// The sign-up questions. One list shared by the onboarding page (what to ask)
// and the profile API (what to accept), so the two can't drift apart.
// Client-safe: no server imports.

export interface OnboardingQuestion {
  id: string;
  title: string;
  options: { id: string; label: string }[];
}

export const USE_QUESTION: OnboardingQuestion = {
  id: "use",
  title: "How will you use Vyris?",
  options: [
    { id: "work", label: "For work" },
    { id: "student", label: "I'm a student" },
  ],
};

export const WORK_QUESTIONS: OnboardingQuestion[] = [
  {
    id: "workRole",
    title: "What do you do?",
    options: [
      { id: "agency", label: "Agency or studio" },
      { id: "founder", label: "Founder" },
      { id: "freelancer", label: "Freelancer" },
      { id: "manager", label: "Manager at a company" },
      { id: "other", label: "Other" },
    ],
  },
  {
    id: "team",
    title: "Just you, or a team?",
    options: [
      { id: "solo", label: "Just me" },
      { id: "team", label: "Me and a team" },
    ],
  },
  {
    id: "workFocus",
    title: "What should Vyris handle first?",
    options: [
      { id: "client_promises", label: "Promises I made to clients" },
      { id: "unanswered_emails", label: "Emails I forget to answer" },
      { id: "daily_plan", label: "My daily plan" },
      { id: "team_tasks", label: "My team's tasks" },
    ],
  },
];

export const STUDENT_QUESTIONS: OnboardingQuestion[] = [
  {
    id: "studyLevel",
    title: "Where do you study?",
    options: [
      { id: "school", label: "School" },
      { id: "university", label: "University" },
      { id: "postgrad", label: "Postgraduate" },
    ],
  },
  {
    id: "studentEmail",
    title: "Which email does your university give you?",
    options: [
      { id: "outlook", label: "Outlook / Microsoft" },
      { id: "gmail", label: "Gmail" },
      { id: "unsure", label: "Not sure" },
    ],
  },
  {
    id: "studentFocus",
    title: "What's hardest right now?",
    options: [
      { id: "deadlines", label: "Keeping up with deadlines" },
      { id: "study_time", label: "Planning study time" },
      { id: "group_projects", label: "Group projects" },
      { id: "email_overload", label: "Too many emails" },
    ],
  },
];

export const LANGUAGE_QUESTION: OnboardingQuestion = {
  id: "language",
  title: "Which language should Vyris use?",
  options: [
    { id: "en", label: "English" },
    { id: "ar", label: "العربية" },
  ],
};

/** Free-text answer asked under "Where do you study?". */
export const SCHOOL_NAME_MAX = 120;

export type OnboardingAnswers = Record<string, string>;

const ALL_QUESTIONS = [USE_QUESTION, ...WORK_QUESTIONS, ...STUDENT_QUESTIONS, LANGUAGE_QUESTION];

/**
 * Keep only known questions with known option ids (plus a trimmed school
 * name). Returns null for anything that isn't a plain object. Unknown keys are
 * dropped, never stored: this is user input going into the database.
 */
export function cleanOnboardingAnswers(raw: unknown): OnboardingAnswers | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const input = raw as Record<string, unknown>;
  const out: OnboardingAnswers = {};
  for (const q of ALL_QUESTIONS) {
    const value = input[q.id];
    if (typeof value === "string" && q.options.some((o) => o.id === value)) out[q.id] = value;
  }
  if (typeof input.schoolName === "string") {
    const name = input.schoolName.replace(/\s+/g, " ").trim().slice(0, SCHOOL_NAME_MAX);
    if (name) out.schoolName = name;
  }
  return out;
}

/** The questions to ask after "How will you use Vyris?". */
export function questionsFor(use: string | undefined): OnboardingQuestion[] {
  return use === "student" ? STUDENT_QUESTIONS : WORK_QUESTIONS;
}

/** One line for the AI about who the user is, from their sign-up answers. */
export function describeAnswers(answers: OnboardingAnswers | null | undefined): string | null {
  if (!answers) return null;
  const label = (q: OnboardingQuestion) => q.options.find((o) => o.id === answers[q.id])?.label;
  const parts: string[] = [];
  if (answers.use === "student") {
    const level = label(STUDENT_QUESTIONS[0]);
    if (level) parts.push(`student (${level}${answers.schoolName ? `, ${answers.schoolName}` : ""})`);
    const focus = label(STUDENT_QUESTIONS[2]);
    if (focus) parts.push(`hardest right now: ${focus}`);
  } else if (answers.use === "work") {
    const role = label(WORK_QUESTIONS[0]);
    if (role) parts.push(`works as: ${role}`);
    const focus = label(WORK_QUESTIONS[2]);
    if (focus) parts.push(`wants help first with: ${focus}`);
  }
  if (answers.language === "ar") parts.push("prefers Arabic when their language is unclear");
  return parts.length ? parts.join("; ") : null;
}
