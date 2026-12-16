"use client";

import { useSearchParams } from "next/navigation";

const MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "This email already has a Vyris account. Sign in with your email and password, then connect Google from the Calendar page.",
  AccessDenied: "Google didn't allow this sign-in.",
  Configuration: "Sign-in isn't configured correctly on the server.",
  OAuthCallback: "Google sign-in failed on the way back to Vyris. Please try again.",
  OAuthSignin: "Could not start Google sign-in. Please try again.",
  Callback: "Sign-in failed. Please try again.",
  SessionRequired: "Please sign in to continue.",
  CredentialsSignin: "Invalid email or password.",
  OutlookConnectOnly:
    "Outlook can't be used to sign in. Sign in to Vyris first, then connect Outlook from the Inbox or Calendar page.",
};

const CONNECT_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked: "That account is already linked to another Vyris user.",
  AccessDenied: "Access wasn't granted.",
  Configuration: "This connection isn't set up on the server yet.",
  OAuthCallback: "The provider didn't finish the sign-in. Please try again.",
  OAuthSignin: "The provider sign-in couldn't start. Please try again.",
};

export function AuthErrorNotice({ connect = false }: { connect?: boolean }) {
  const code = useSearchParams().get(connect ? "authError" : "error");
  if (!code) return null;
  const message = connect
    ? `Couldn't connect your account. ${CONNECT_MESSAGES[code] ?? "Please try again."}`
    : MESSAGES[code] ?? "Sign-in failed.";
  return (
    <div
      role="alert"
      className={`text-xs text-[#ff5555] bg-red-950/20 border border-red-500/10 rounded-lg p-3 text-center ${connect ? "mx-4 mt-3" : "mb-4"}`}
    >
      {message} ({code})
    </div>
  );
}
