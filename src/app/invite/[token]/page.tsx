"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { signIn, useSession } from "next-auth/react";
import Link from "next/link";
import { VyrisMark } from "@/components/ui/VyrisMark";

export default function InvitePage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { status } = useSession();
  const [state, setState] = useState<"idle" | "accepting" | "error" | "success">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [teamName, setTeamName] = useState<string | null>(null);

  async function accept() {
    setState("accepting");
    try {
      const res = await fetch("/api/invites/accept", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: params.token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setState("error");
        setMessage(data.message ?? "Could not accept this invite.");
        return;
      }
      setTeamName(data.teamName);
      setState("success");
      setTimeout(() => window.location.assign("/dashboard"), 1500);
    } catch {
      setState("error");
      setMessage("Something went wrong. Try again.");
    }
  }

  useEffect(() => {
    if (status === "authenticated" && state === "idle") {
      accept();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <div className="max-w-sm w-full text-center">
        <VyrisMark size="lg" className="mx-auto mb-6" />

        {status === "loading" && <p className="text-sm text-muted">Loading…</p>}

        {status === "unauthenticated" && (
          <>
            <h1 className="font-display text-2xl mb-2">You&apos;ve been invited to Vyris</h1>
            <p className="text-sm text-muted mb-8">
              Sign in or create an account to accept and join the team.
            </p>
            <Link
              href={`/login?callbackUrl=${encodeURIComponent(`/invite/${params.token}`)}`}
              className="block w-full px-6 py-3 rounded-lg text-sm font-medium bg-brass text-white"
            >
              Sign in with email
            </Link>
            <button
              onClick={() => signIn("google", { callbackUrl: `/invite/${params.token}` })}
              className="w-full mt-3 px-6 py-3 rounded-lg text-sm font-medium bg-panel-2 border border-line text-ink-text"
            >
              Continue with Google
            </button>
            <p className="text-xs text-muted mt-6">
              New to Vyris?{" "}
              <Link
                href={`/signup?callbackUrl=${encodeURIComponent(`/invite/${params.token}`)}`}
                className="text-brass hover:underline"
              >
                Create an account
              </Link>
            </p>
          </>
        )}

        {status === "authenticated" && state === "accepting" && (
          <p className="text-sm text-muted">Joining the team…</p>
        )}

        {status === "authenticated" && state === "success" && (
          <>
            <h1 className="font-display text-2xl mb-2">Welcome to {teamName}</h1>
            <p className="text-sm text-muted">Taking you to your Command Center…</p>
          </>
        )}

        {status === "authenticated" && state === "error" && (
          <>
            <h1 className="font-display text-2xl mb-2">Couldn&apos;t join</h1>
            <p className="text-sm text-muted mb-6">{message}</p>
            <button
              onClick={() => router.push("/dashboard")}
              className="w-full px-6 py-3 rounded-lg text-sm font-medium bg-panel-2"
            >
              Go to Command Center
            </button>
          </>
        )}
      </div>
    </div>
  );
}
