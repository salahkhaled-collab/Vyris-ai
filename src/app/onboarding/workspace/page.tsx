"use client";

import { track } from "@/lib/analytics";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { connectGoogle } from "@/lib/google-connect";
import { connectOutlook } from "@/lib/outlook-connect";
import { WORKSPACE_HINT_KEY } from "@/lib/user-context";
import { GoogleConnectDialog } from "@/components/onboarding/GoogleConnectDialog";
import { Plus, ShieldCheck } from "lucide-react";
import {
  LANGUAGE_QUESTION,
  ONBOARDING_ROLES,
  WORK_QUESTIONS,
  setupCopy,
  type OnboardingAnswers,
} from "@/lib/onboarding";

type Step = "role" | "connect" | "setup";
const SETUP_RETURN = "/onboarding/workspace?step=setup";
const REVIEW = "/review?welcome=1";

const option = (active: boolean) =>
  cn(
    "w-full text-left rounded-xl border px-5 py-4 text-sm font-medium transition-colors",
    active ? "border-brass bg-brass-soft text-brass" : "border-line bg-panel text-ink-text hover:bg-brass-soft/40"
  );
const primary = "w-full px-6 py-3 rounded-lg text-sm font-medium bg-brass text-white transition-opacity disabled:opacity-60";
const secondary = "w-full px-6 py-3 rounded-lg text-sm font-medium border border-line bg-panel text-ink-text hover:bg-brass-soft/40 transition-opacity disabled:opacity-60";
const quiet = "block w-full mt-4 text-xs text-muted hover:text-ink-text transition-colors disabled:opacity-60";
const field =
  "w-full px-3.5 py-2.5 bg-panel-2 border border-line rounded-lg text-sm text-ink-text placeholder-muted focus:outline-none focus:border-brass transition-colors";

const roleLabel = (id: string) => WORK_QUESTIONS[0].options.find((o) => o.id === id)?.label ?? id;

export default function OnboardingPage() {
  const [answers, setAnswers] = useState<OnboardingAnswers>({ use: "work" });
  const [step, setStep] = useState<Step>("role");
  const [outlookAvailable, setOutlookAvailable] = useState(false);
  const [googleOpen, setGoogleOpen] = useState(false);
  const [names, setNames] = useState<string[]>(["", "", ""]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeGoogle = useCallback(() => setGoogleOpen(false), []);

  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && setBusy(false);
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  useEffect(() => {
    const resume = new URLSearchParams(window.location.search).get("step") === "setup";
    fetch("/api/profile")
      .then((res) => res.json())
      .then((data) => {
        setOutlookAvailable(Boolean(data.outlookAvailable));
        const saved = data.onboardingAnswers as OnboardingAnswers | null;
        if (resume && saved?.use === "work") {
          setAnswers(saved);
          setStep("setup");
        }
      })
      .catch(() => {});
  }, []);

  const student = answers.use === "student";
  const copy = setupCopy(answers.workRole);
  const total = student ? 2 : 3;
  const index = step === "role" ? 1 : step === "connect" ? 2 : 3;

  async function patchProfile(body: Record<string, unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message ?? `Could not save (${res.status}). Try again.`);
      }
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save. Try again.");
      setBusy(false);
      return false;
    }
  }

  function rememberMode() {
    try {
      const hint = JSON.parse(localStorage.getItem(WORKSPACE_HINT_KEY) ?? "null");
      if (hint && hint.role === "OWNER" && !hint.isTeam) {
        localStorage.setItem(WORKSPACE_HINT_KEY, JSON.stringify({ ...hint, mode: student ? "STUDENT" : "WORK" }));
      }
    } catch {
    }
  }

  async function chooseRole(next: OnboardingAnswers) {
    setAnswers(next);
    if (!(await patchProfile({ onboardingAnswers: next, ...(next.use === "work" ? { workspaceType: "PERSONAL" } : {}) }))) return;
    rememberMode();
    setBusy(false);
    setStep("connect");
  }

  async function connect(provider: "gmail" | "outlook") {
    if (student) {
      if (!(await patchProfile({ onboarded: true }))) return;
      track("onboarding_complete");
      if (provider === "gmail") return connectGoogle(["gmail", "calendar"], "/dashboard");
      return connectOutlook("/dashboard");
    }
    if (provider === "gmail") return setGoogleOpen(true);
    setBusy(true);
    connectOutlook(SETUP_RETURN);
  }

  async function skipConnect() {
    if (!student) return setStep("setup");
    if (!(await patchProfile({ onboarded: true }))) return;
    track("onboarding_complete");
    window.location.assign("/dashboard");
  }

  async function finishSetup(list: string[]) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ names: list }),
      });
      if (!res.ok) throw new Error("Could not save. Try again.");
      track("onboarding_complete");
      window.location.assign(REVIEW);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save. Try again.");
      setBusy(false);
    }
  }

  async function trySample() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/demo", { method: "POST" });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.message ?? "Couldn't create the sample data. Try again.");
      }
      await finishSetup([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the sample data. Try again.");
      setBusy(false);
    }
  }

  const filled = names.map((n) => n.trim()).filter(Boolean);

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <div className="max-w-lg w-full">
        <div className="text-[11px] uppercase tracking-[0.18em] text-brass mb-2">
          Step {index} of {total}
        </div>

        {step === "role" && (
          <>
            <h1 className="font-display text-3xl mb-2">What do you do?</h1>
            <p className="text-sm text-muted mb-8">Vyris sets up your workspace to match.</p>
            <div className="space-y-3">
              {ONBOARDING_ROLES.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  onClick={() => void chooseRole({ use: "work", workRole: id, ...(answers.language ? { language: answers.language } : {}) })}
                  className={option(answers.use === "work" && answers.workRole === id)}
                >
                  {roleLabel(id)}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => void chooseRole({ use: "student", ...(answers.language ? { language: answers.language } : {}) })}
              className={quiet}
            >
              I&apos;m a student
            </button>
            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-muted">
              <span>{LANGUAGE_QUESTION.title}</span>
              {LANGUAGE_QUESTION.options.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  dir="auto"
                  aria-pressed={(answers.language ?? "en") === o.id}
                  onClick={() => setAnswers((a) => ({ ...a, language: o.id }))}
                  className={cn("px-2 py-1 rounded-md", (answers.language ?? "en") === o.id ? "bg-brass-soft text-brass" : "hover:text-ink-text")}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </>
        )}

        {step === "connect" && (
          <>
            <h1 className="font-display text-3xl mb-2">Connect your inbox</h1>
            <p className="text-sm text-muted mb-4">
              {student
                ? "Vyris reads your email and calendar to spot deadlines, class changes and emails you need to answer."
                : "Vyris reads new email, spots requests, deadlines and questions, and suggests tasks and reply drafts. You approve each one."}
            </p>
            <div className="flex gap-2 rounded-lg bg-panel-2 border border-line p-3 text-xs text-muted mb-6">
              <ShieldCheck className="w-4 h-4 text-signal shrink-0" strokeWidth={1.75} />
              <span>
                You give Vyris permission to read your email, send the replies you approve, and use your calendar. It never sends an
                email or changes your calendar without your OK. Disconnect any time in Settings, Integrations.
              </span>
            </div>
            <div className="space-y-3">
              <button type="button" onClick={() => void connect("gmail")} disabled={busy} className={primary}>
                Connect Gmail
              </button>
              <button type="button" onClick={() => void connect("outlook")} disabled={busy || !outlookAvailable} className={secondary}>
                {outlookAvailable ? "Connect Outlook" : "Outlook: coming soon"}
              </button>
            </div>
            <button type="button" onClick={() => void skipConnect()} disabled={busy} className={quiet}>
              {busy ? "Saving…" : "Skip for now"}
            </button>
            <GoogleConnectDialog open={googleOpen} onClose={closeGoogle} features={["gmail", "calendar"]} returnTo={SETUP_RETURN} />
          </>
        )}

        {step === "setup" && (
          <>
            <h1 className="font-display text-3xl mb-2">{copy.title}</h1>
            <p className="text-sm text-muted mb-6">{copy.hint}</p>
            <div className="space-y-2">
              {names.map((n, i) => (
                <input
                  key={i}
                  type="text"
                  dir="auto"
                  value={n}
                  maxLength={120}
                  autoFocus={i === 0}
                  aria-label={`${copy.title} ${i + 1}`}
                  placeholder={i === 0 ? copy.placeholder : "Another one (optional)"}
                  onChange={(e) => setNames((all) => all.map((x, j) => (j === i ? e.target.value : x)))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && i === names.length - 1 && names.length < 10) setNames((all) => [...all, ""]);
                  }}
                  className={field}
                />
              ))}
            </div>
            {names.length < 10 && (
              <button
                type="button"
                onClick={() => setNames((all) => [...all, ""])}
                className="mt-2 inline-flex items-center gap-1 text-xs text-brass hover:underline"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} /> Add another
              </button>
            )}
            <button type="button" onClick={() => void finishSetup(filled)} disabled={busy || filled.length === 0} className={cn(primary, "mt-6")}>
              {busy ? "Setting up…" : "Continue"}
            </button>
            <button type="button" onClick={() => void trySample()} disabled={busy} className={cn(secondary, "mt-3")}>
              Try with sample data first
            </button>
            <button type="button" onClick={() => void finishSetup([])} disabled={busy} className={quiet}>
              Skip for now
            </button>
          </>
        )}

        {error && <div role="alert" className="mt-4 text-sm text-red-600">{error}</div>}

        {step !== "role" && (
          <button
            type="button"
            onClick={() => setStep(step === "setup" ? "connect" : "role")}
            disabled={busy}
            className="block mt-6 text-xs text-muted hover:text-ink-text transition-colors disabled:opacity-60"
          >
            ← Back
          </button>
        )}
      </div>
    </div>
  );
}
