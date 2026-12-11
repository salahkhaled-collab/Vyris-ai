"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CONSENT_KEY as STORAGE_KEY, updateConsent } from "@/lib/analytics";

export function CookieConsent() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (!stored) setVisible(true);
    } catch {
    }
  }, []);

  function choose(value: "accepted" | "declined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
    }
    updateConsent(value === "accepted");
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="region"
      aria-label="Cookie consent"
      className="fixed bottom-0 inset-x-0 sm:bottom-4 sm:inset-x-auto sm:right-4 sm:max-w-sm z-50 bg-panel border-t sm:border border-line sm:rounded-2xl px-4 py-3 sm:p-5 shadow-xl"
    >
      <p className="text-xs sm:text-sm text-ink-text mb-2 sm:mb-4">
        Vyris uses essential cookies to keep you signed in, and optional
        analytics cookies to understand how the product is used. Read our{" "}
        <Link href="/privacy" className="text-brass hover:underline">
          Privacy Policy
        </Link>
        .
      </p>
      <div className="flex items-center gap-3">
        <button
          onClick={() => choose("accepted")}
          className="px-4 py-1.5 sm:py-2 rounded-full text-sm font-medium bg-brass text-white hover:opacity-90 transition-opacity"
        >
          Accept
        </button>
        <button
          onClick={() => choose("declined")}
          className="px-4 py-1.5 sm:py-2 rounded-full text-sm font-medium bg-panel-2 text-ink-text hover:text-brass transition-colors"
        >
          Essential only
        </button>
      </div>
    </div>
  );
}
