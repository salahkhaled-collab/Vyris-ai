"use client";

import { useEffect } from "react";

const KEY = "vyris.activity.day";

export function ActivityPing() {
  useEffect(() => {
    const today = new Date().toISOString().slice(0, 10);
    try {
      if (window.localStorage.getItem(KEY) === today) return;
    } catch {
    }
    fetch("/api/activity", { method: "POST" })
      .then((r) => {
        if (!r.ok) return;
        try {
          window.localStorage.setItem(KEY, today);
        } catch {
        }
      })
      .catch(() => {});
  }, []);
  return null;
}
