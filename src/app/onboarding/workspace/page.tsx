"use client";

import { track } from "@/lib/analytics";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { connectGoogle } from "@/lib/google-connect";
import { connectOutlook } from "@/lib/outlook-connect";
import { WORKSPACE_HINT_KEY } from "@/lib/user-context";
import {
  LANGUAGE_QUESTION,
  SCHOOL_NAME_MAX,
  USE_QUESTION,
  questionsFor,
  type OnboardingAnswers,
  type OnboardingQuestion,
} from "@/lib/onboarding";

// The sign-up questions, one per screen, then "connect your email". Kept at
// this path so existing links (welcome page, /onboarding/role) still land here.
export default function OnboardingQuestionsPage() {
  const [answers, setAnswers] = useState<OnboardingAnswers>({});
  const [step, setStep] = useState(0);
  const [outlookAvailable, setOutlookAvailable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastAdvance = useRef(0);

  // Coming back with the browser's Back button from Google/Microsoft restores
  // this page from cache with the buttons still disabled; re-enable them.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setSaving(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    fetch("/api/profile")
      .then((res) => res.json())
      .then((data) => setOutlookAvailable(Boolean(data.outlookAvailable)))
      .catch(() => {});
  }, []);

  const questions: OnboardingQuestion[] = [USE_QUESTION, ...questionsFor(answers.use), LANGUAGE_QUESTION];
  const total = questions.length + 1; // + the connect screen
  const question = questions[step] as OnboardingQuestion | undefined;
  const isTeam = answers.use === "work" && answers.team === "team";
  const askSchoolName = question?.id === "studyLevel";

  function choose(q: OnboardingQuestion, optionId: string) {
    // A double-click must not also answer the next screen's question.
    if (Date.now() - lastAdvance.current < 400) return;
    // Changing work/student resets the path-specific answers.
    setAnswers((a) =>
      q.id === "use" && a.use !== optionId
        ? { use: optionId, ...(a.language ? { language: a.language } : {}) }
        : { ...a, [q.id]: optionId }
    );
    setError(null);
    // The school-name screen waits for Continue so the name can be typed.
    if (q.id !== "studyLevel") {
      lastAdvance.current = Date.now();
      setStep((s) => s + 1);
    }
  }

  /** Save everything and mark sign-up done. Returns false (and shows why) on failure. */
  async function save(): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          onboardingAnswers: answers,
          ...(answers.use === "work" ? { workspaceType: isTeam ? "TEAM" : "PERSONAL" } : {}),
          onboarded: true,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message ?? `Could not save (${res.status}). Try again.`);
      }
      track("onboarding_complete");
      // The server just set the workspace mode; update the browser's hint too, or
      // the next page shows the old (Work) menu until the profile loads.
      try {
        const hint = JSON.parse(localStorage.getItem(WORKSPACE_HINT_KEY) ?? "null");
        if (hint && hint.role === "OWNER" && !hint.isTeam) {
          localStorage.setItem(WORKSPACE_HINT_KEY, JSON.stringify({ ...hint, mode: answers.use === "student" ? "STUDENT" : "WORK" }));
        }
      } catch {
        // storage unavailable: the profile load corrects it a moment later
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not finish setup. Try again.");
      setSaving(false);
      return false;
    }
  }

  // Team users land where invites are sent; everyone else on the dashboard.
  const destination = isTeam ? "/contacts" : "/dashboard";

  async function finish(connect?: "gmail" | "outlook") {
    if (!(await save())) return;
    if (connect === "gmail") return connectGoogle(["gmail", "calendar"], destination);
    if (connect === "outlook") return connectOutlook(destination);
    // Full load so the menu picks up the workspace mode just set.
    window.location.assign(destination);
  }

  // Outlook is always listed; until its Microsoft keys are set it shows as coming soon.
  const outlookFirst = answers.studentEmail === "outlook";
  const connectButtons = [
    { id: "gmail" as const, label: "Connect Gmail", disabled: false },
    {
      id: "outlook" as const,
      label: outlookAvailable ? "Connect Outlook" : "Outlook: coming soon",
      disabled: !outlookAvailable,
    },
  ];
  if (outlookFirst && outlookAvailable) connectButtons.reverse();

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="max-w-lg w-full">
        <div className="text-[11px] uppercase tracking-[0.18em] text-brass mb-2">
          Step {Math.min(step + 1, total)} of {total}
        </div>

        {question ? (
          <>
            <h1 className="font-display text-3xl mb-8">{question.title}</h1>
            <div className="space-y-3">
              {question.options.map((opt) => {
                const active = answers[question.id] === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => choose(question, opt.id)}
                    dir="auto"
                    className={cn(
                      "w-full text-left rounded-xl border px-5 py-4 text-sm font-medium transition-colors",
                      active ? "border-brass bg-brass-soft text-brass" : "border-line bg-panel text-ink-text hover:bg-brass-soft/40"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {askSchoolName && (
              <>
                <input
                  type="text"
                  value={answers.schoolName ?? ""}
                  onChange={(e) => setAnswers((a) => ({ ...a, schoolName: e.target.value }))}
                  maxLength={SCHOOL_NAME_MAX}
                  placeholder="University or school name (optional)"
                  aria-label="University or school name (optional)"
                  dir="auto"
                  className="w-full mt-4 px-3.5 py-2.5 bg-panel-2 border border-line rounded-lg text-sm text-ink-text placeholder-muted focus:outline-none focus:border-brass transition-colors"
                />
                <button
                  type="button"
                  onClick={() => setStep((s) => s + 1)}
                  disabled={!answers.studyLevel}
                  className={cn(
                    "w-full mt-6 px-6 py-3 rounded-lg text-sm font-medium transition-opacity",
                    answers.studyLevel ? "bg-brass text-white" : "bg-panel-2 text-muted cursor-not-allowed opacity-60"
                  )}
                >
                  Continue
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <h1 className="font-display text-3xl mb-2">Connect your email and calendar</h1>
            <p className="text-sm text-muted mb-8">
              {answers.use === "student"
                ? "Vyris reads your email and calendar to spot deadlines, class changes and emails you need to answer."
                : "Vyris reads your inbox and calendar to find promises, replies you owe and what's next."}
              {isTeam && " After this, you can invite your team."}
              {outlookFirst && !outlookAvailable && " Outlook is almost ready: skip for now and connect it later from the Calendar page."}
            </p>
            <div className="space-y-3">
              {connectButtons.map((b, i) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => finish(b.id)}
                  disabled={saving || b.disabled}
                  className={cn(
                    "w-full px-6 py-3 rounded-lg text-sm font-medium transition-opacity disabled:opacity-60",
                    i === 0 ? "bg-brass text-white" : "border border-line bg-panel text-ink-text hover:bg-brass-soft/40"
                  )}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => finish()}
              disabled={saving}
              className="block w-full mt-4 text-xs text-muted hover:text-ink-text transition-colors disabled:opacity-60"
            >
              {saving ? "Setting up…" : "Skip for now"}
            </button>
          </>
        )}

        {error && <div className="mt-4 text-sm text-signal">{error}</div>}

        {step > 0 && (
          <button
            type="button"
            onClick={() => setStep((s) => s - 1)}
            disabled={saving}
            className="block mt-6 text-xs text-muted hover:text-ink-text transition-colors disabled:opacity-60"
          >
            ← Back
          </button>
        )}
      </div>
    </div>
  );
}
