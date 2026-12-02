"use client";

import { signIn } from "next-auth/react";

/**
 * Ask Microsoft for read access to Outlook mail and calendar, then come back
 * to `returnTo` (an app path) or the current page. The user is already signed
 * in, so NextAuth links the Microsoft account to them.
 */
export function connectOutlook(returnTo?: string): void {
  const here = typeof window !== "undefined" ? window.location.href : "/";
  const callbackUrl = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : here;
  void signIn("azure-ad", { callbackUrl });
}
