"use client";

import { signIn } from "next-auth/react";

export function connectOutlook(returnTo?: string): void {
  const here = typeof window !== "undefined" ? window.location.href : "/";
  const callbackUrl = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : here;
  void signIn("azure-ad", { callbackUrl });
}
