export type Plan = "FREE" | "PRO" | "TEAM";

export interface Limits {
  inboxes: number;
  proposalsPerMonth: number;
  seats: number;
}

export const PLAN_LIMITS: Record<Plan, Limits> = {
  FREE: { inboxes: 1, proposalsPerMonth: 50, seats: 1 },
  PRO: { inboxes: 3, proposalsPerMonth: Infinity, seats: 1 },
  TEAM: { inboxes: 3, proposalsPerMonth: Infinity, seats: 5 },
};

export const TRIAL_DAYS = 14;

export interface PlanCard {
  plan: Plan;
  name: string;
  price: number;
  audience: string;
  features: string[];
}

export const PLAN_CARDS: PlanCard[] = [
  {
    plan: "FREE",
    name: "Free",
    price: 0,
    audience: "Try Vyris on one inbox.",
    features: ["1 connected inbox", "50 email suggestions a month", "Tasks, projects, calendar and docs", "Just you"],
  },
  {
    plan: "PRO",
    name: "Pro",
    price: 19,
    audience: "For freelancers and store owners running it all themselves.",
    features: ["Up to 3 connected inboxes", "Unlimited email suggestions", "Replies drafted for your approval", "Just you", `${TRIAL_DAYS}-day free trial`],
  },
  {
    plan: "TEAM",
    name: "Team",
    price: 49,
    audience: "For small agencies sharing clients and projects.",
    features: ["Everything in Pro", "Up to 5 seats", "Shared projects, boards and docs", "Assign and review work together"],
  },
];

export const PLAN_NAMES: Record<Plan, string> = { FREE: "Free", PRO: "Pro", TEAM: "Team" };
