"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { useSession } from "next-auth/react";
import { confirmSignedOut } from "@/lib/load";

export type Role = "CEO" | "FOUNDER" | "EXECUTIVE" | "MANAGER" | "OTHER";
export type WorkspaceType = "PERSONAL" | "TEAM";
export type WorkspaceMode = "WORK" | "STUDENT";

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

export const WORKSPACE_HINT_KEY = "vyris.workspace";

export function UserProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [profile, setProfile] = useState<UserProfile>(defaultProfile);

  useEffect(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(WORKSPACE_HINT_KEY) ?? "null");
      if (cached && typeof cached.name === "string" && (cached.mode === "WORK" || cached.mode === "STUDENT")) {
        setProfile((p) => (p.workspace ? p : { ...p, workspace: cached }));
      }
    } catch {
    }
  }, []);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (status !== "authenticated") {
      if (status === "loading") {
        setProfile((p) => ({ ...defaultProfile, workspace: p.workspace }));
      } else {
        setProfile(defaultProfile);
        try {
          localStorage.removeItem(WORKSPACE_HINT_KEY);
        } catch {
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
        }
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

export function useSignedOut() {
  const { status } = useSession();
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    setSignedOut(false);
    if (status !== "unauthenticated") return;
    let active = true;
    void confirmSignedOut().then((out) => active && setSignedOut(out));
    return () => {
      active = false;
    };
  }, [status]);
  return signedOut;
}

export function useUser() {
  const ctx = useContext(UserContext);
  if (!ctx) throw new Error("useUser must be used within UserProvider");
  return ctx;
}
