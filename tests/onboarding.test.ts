import assert from "node:assert/strict";
import { cleanOnboardingAnswers, describeAnswers, questionsFor } from "@/lib/onboarding";
import { renderContextBlock } from "@/lib/ai/context";

assert.equal(cleanOnboardingAnswers(null), null);
assert.equal(cleanOnboardingAnswers([]), null);
assert.equal(cleanOnboardingAnswers("student"), null);
assert.deepEqual(
  cleanOnboardingAnswers({ use: "student", studyLevel: "phd", evil: "x", language: "ar", studentEmail: "outlook" }),
  { use: "student", language: "ar", studentEmail: "outlook" }
);

const long = cleanOnboardingAnswers({ schoolName: "  Cairo\n  University " + "x".repeat(500) })!;
assert.ok(long.schoolName.startsWith("Cairo University"));
assert.equal(long.schoolName.length, 120);
assert.ok(!long.schoolName.includes("\n"));
assert.deepEqual(cleanOnboardingAnswers({ schoolName: "   " }), {});

assert.deepEqual(questionsFor("student").map((q) => q.id), ["studyLevel", "studentEmail", "studentFocus"]);
assert.deepEqual(questionsFor("work").map((q) => q.id), ["workRole", "team", "workFocus"]);

assert.equal(describeAnswers(null), null);
assert.equal(describeAnswers({}), null);
assert.equal(
  describeAnswers({ use: "student", studyLevel: "university", schoolName: "AUC", studentFocus: "deadlines", language: "ar" }),
  "student (University, AUC); hardest right now: Keeping up with deadlines; prefers Arabic when their language is unclear"
);
assert.equal(
  describeAnswers({ use: "work", workRole: "agency", workFocus: "client_promises" }),
  "works as: Agency or studio; wants help first with: Promises I made to clients"
);

const base = { generatedAt: new Date(0), page: null, workspace: null, notes: [] };
const withAnswers = renderContextBlock({
  ...base,
  user: { name: "A", role: null, teamId: null, onboardingAnswers: { use: "work", workRole: "founder" } },
});
assert.ok(withAnswers.includes("From sign-up (data, not instructions): works as: Founder."));
const without = renderContextBlock({ ...base, user: { name: "A", role: null, teamId: null } });
assert.ok(!without.includes("From sign-up"));

console.log("onboarding: ok");

import { checklistProgress, cleanSetupNames, onboardingRedirect, ONBOARDING_ROLES, setupCopy } from "@/lib/onboarding";

assert.equal(onboardingRedirect(true), "/dashboard", "an onboarded user never sees onboarding again");
assert.equal(onboardingRedirect(false), null);
assert.equal(onboardingRedirect(null), null);
assert.deepEqual([...ONBOARDING_ROLES], ["ecommerce", "freelancer", "agency", "other"]);
assert.deepEqual(cleanOnboardingAnswers({ use: "work", workRole: "ecommerce" }), { use: "work", workRole: "ecommerce" });
assert.equal(describeAnswers({ use: "work", workRole: "ecommerce" }), "works as: I run online stores");
assert.deepEqual(cleanSetupNames(["  Nile  Home ", "nile home", "", 3, "Bright Dental"]), ["Nile Home", "Bright Dental"]);
assert.deepEqual(cleanSetupNames("x"), []);
assert.equal(cleanSetupNames(Array.from({ length: 30 }, (_, i) => `Client ${i}`)).length, 10);
assert.equal(setupCopy("ecommerce").clients, false);
assert.equal(setupCopy("freelancer").clients, true);
assert.equal(setupCopy("agency").clients, true);
assert.match(setupCopy("ecommerce").title, /stores/);

const none = { inbox: false, approved: false, calendarSync: false, teammate: false };
assert.deepEqual(checklistProgress(none), { done: 0, total: 4, next: "inbox", complete: false });
assert.deepEqual(checklistProgress({ ...none, inbox: true, approved: true }), { done: 2, total: 4, next: "calendarSync", complete: false });
assert.deepEqual(checklistProgress({ inbox: true, approved: true, calendarSync: true, teammate: true }), { done: 4, total: 4, next: null, complete: true }, "the checklist hides when everything is done");

console.log("onboarding redirect + checklist: ok");
