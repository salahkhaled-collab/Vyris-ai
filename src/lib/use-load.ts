"use client";

import { useEffect, useRef, useState } from "react";
import { getJson } from "@/lib/load";

export function useLoad<T>(url: string, pick: (data: any) => T) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const pickRef = useRef(pick);
  pickRef.current = pick;

  useEffect(() => {
    let live = true;
    setData(null);
    setFailed(false);
    getJson(url)
      .then((d) => live && setData(pickRef.current(d)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [url, attempt]);

  return { data, failed, retry: () => setAttempt((n) => n + 1) };
}
