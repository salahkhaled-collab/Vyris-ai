"use client";

import { signIn } from "next-auth/react";
import { connectParams, type GoogleFeature } from "@/lib/google-scopes";

export function connectGoogle(feature: GoogleFeature | GoogleFeature[], returnTo?: string): void {
  const here = typeof window !== "undefined" ? window.location.href : "/";
  const callbackUrl = returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : here;
  void signIn("google", { callbackUrl }, connectParams(feature));
}
