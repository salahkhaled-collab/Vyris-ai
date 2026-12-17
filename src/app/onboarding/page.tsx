"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { VyrisMark } from "@/components/ui/VyrisMark";
import { useUser } from "@/lib/user-context";

export default function OnboardingWelcomePage() {
  const router = useRouter();
  const { completeOnboarding } = useUser();
  const [skipping, setSkipping] = useState(false);

  async function skip() {
    setSkipping(true);
    try {
      await completeOnboarding();
    } catch {
    }
    router.push("/dashboard");
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-md w-full text-center">
        <VyrisMark size="lg" className="mx-auto mb-6" />
        <h1 className="font-display text-3xl mb-3">Welcome to Vyris</h1>
        <p className="text-sm text-muted leading-relaxed mb-8">
          Three short steps: tell Vyris what you do, connect your inbox, and add
          your clients or stores. Then Vyris turns email into tasks for you to approve.
        </p>
        <Link
          href="/onboarding/workspace"
          className="inline-flex items-center justify-center px-6 py-3 rounded-lg text-sm font-medium bg-brass text-white w-full"
        >
          Get started
        </Link>
        <button
          type="button"
          onClick={skip}
          disabled={skipping}
          className="block w-full mt-4 text-xs text-muted hover:text-ink-text transition-colors disabled:opacity-60"
        >
          {skipping ? "Skipping…" : "Skip for now"}
        </button>
      </div>
    </div>
  );
}
