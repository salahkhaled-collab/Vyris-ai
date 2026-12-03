"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";

export type Role = "CEO" | "FOUNDER" | "EXECUTIVE" | "MANAGER" | "OTHER";
export type WorkspaceType = "PERSONAL" | "TEAM";
export type WorkspaceMode = "WORK" | "STUDENT";

/** The workspace the app has open (ADR 0001). */
export interface ActiveWorkspaceInfo {
  id: string;
  name: string;
  mode: WorkspaceMode;
  isTeam: boolean;
  role: "OWNER" | "ADMIN" | "MEMBER";
}

interface UserProfile {
  role: Role | null;
  workspaceType: WorkspaceType | null;
  onboarded: boolean;
  dashboardLayout: string[];
  workspace: ActiveWorkspaceInfo | null;
}

interface UserContextValue extends UserProfile {
  loading: boolean;
  setRole: (role: Role) => Promise<void>;
  setWorkspaceType: (type: WorkspaceType) => Promise<void>;
  completeOnboarding: () => Promise<void>;
  setDashboardLayout: (order: string[]) => Promise<void>;
}

const defaultProfile: UserProfile = {
  role: null,
  workspaceType: null,
  onboarded: false,
  dashboardLayout: [],
  workspace: null,
};

const UserContext = createContext<UserContextValue | null>(null);

/** Browser hint of the last open workspace (name and mode only; no data). */
export const WORKSPACE_HINT_KEY = "vyris.workspace";

export function UserProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [profile, setProfile] = useState<UserProfile>(defaultProfile);

  // Show the last workspace's menu straight away instead of the Work menu
  // while the profile loads. It's only a hint; the server's answer replaces it.
  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(WORKSPACE_HINT_KEY) ?? "null");
      if (cached && typeof cached.name === "string" && (cached.mode === "WORK" || cached.mode === "STUDENT")) {
        setProfile((p) => (p.workspace ? p : { ...p, workspace: cached }));
      }
    } catch {
      // storage unavailable: just load normally
    }
  }, []);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (status !== "authenticated") {
      if (status === "loading") {
        // Keep the workspace hint while the session loads.
        setProfile((p) => ({ ...defaultProfile, workspace: p.workspace }));
      } else {
        setProfile(defaultProfile);
        try {
          localStorage.removeItem(WORKSPACE_HINT_KEY);
        } catch {
          // storage unavailable
        }
      }
      setLoading(status === "loading");
      return;
    }

    let active = true;
    setLoading(true);
    fetch("/api/profile")
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setProfile({
          role: data.role ?? null,
          workspaceType: data.workspaceType ?? null,
          onboarded: data.onboarded ?? false,
          dashboardLayout: data.dashboardLayout ?? [],
          workspace: data.workspace ?? null,
        });
        try {
          if (data.workspace) localStorage.setItem(WORKSPACE_HINT_KEY, JSON.stringify(data.workspace));
        } catch {
          // storage unavailable
        }
        // Remember the browser's time zone, so daily numbers use the user's own day.
        try {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
          if (tz && tz !== data.timeZone) {
            void fetch("/api/profile", {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ timeZone: tz }),
            }).catch(() => {});
          }
        } catch {
          // Intl unavailable: snapshots fall back to UTC days
        }
      })
      .catch(() => {
        if (active) setProfile(defaultProfile);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [status]);

  const patch = useCallback(async (body: Partial<UserProfile>) => {
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const updated = await res.json();
      setProfile((p) => ({ ...p, ...updated }));
    } else {
      const data = await res.json().catch(() => ({}));
      console.error("Profile update failed:", res.status, data);
      throw new Error(data.message ?? `Could not save (${res.status}). Try again.`);
    }
  }, []);

  const value: UserContextValue = {
    ...profile,
    loading,
    setRole: (role) => patch({ role }),
    setWorkspaceType: (workspaceType) => patch({ workspaceType }),
    completeOnboarding: () => patch({ onboarded: true }),
    setDashboardLayout: (dashboardLayout) => patch({ dashboardLayout }),
  };

  return <UserContext.Provider value={value}>{children}</UserContext.Provider>;
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used within UserProvider");
  return ctx;
}
