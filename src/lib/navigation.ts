import {
  Target,
  GitBranch,
  AlertTriangle,
  Home,
  Settings,
  Bell,
  FolderKanban,
  Calendar,
  Video,
  MessageSquare,
  Bot,
  Users,
  FileText,
  GraduationCap,
  ListChecks,
  Activity,
  PenTool,
  Wand2,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  primary?: boolean;
}

export interface NavGroup {
  label: string;
  items: NavItem[];
}

export const navigation: NavGroup[] = [
  {
    label: "Overview",
    items: [
      { label: "Home", href: "/dashboard", icon: Home, primary: true },
    ],
  },
  {
    label: "Advisory",
    items: [
      { label: "Strategic Planning", href: "/strategy", icon: Target },
      { label: "Decision Support", href: "/decisions", icon: GitBranch },
      { label: "Risks", href: "/risks", icon: AlertTriangle },
    ],
  },
  {
    label: "Work",
    items: [
      { label: "Inbox", href: "/inbox", icon: Bell },
      { label: "Projects", href: "/projects", icon: FolderKanban },
      { label: "Tasks", href: "/tasks", icon: ListChecks },
      { label: "Activity", href: "/activity", icon: Activity },
      { label: "Calendar", href: "/calendar", icon: Calendar },
      { label: "Meetings", href: "/meetings", icon: Video },
    ],
  },
  {
    label: "Operations",
    items: [
      { label: "Communications", href: "/comms", icon: MessageSquare },
      { label: "AI & Automation", href: "/automation", icon: Bot },
      { label: "Bots", href: "/bots", icon: Wand2 },
      { label: "Contacts", href: "/contacts", icon: Users },
      { label: "Documents", href: "/documents", icon: FileText },
      { label: "Whiteboards", href: "/boards", icon: PenTool },
    ],
  },
];

// Still deferred — no real backend/UI yet (see /areas/vyris.md audit notes).
// Code and routes still exist — just not linked from nav.
// export const secondaryNavigation: NavGroup = {
//   label: "More",
//   items: [
//     { label: "Business Development", href: "/biz-dev", icon: TrendingUp },
//     { label: "Personal Brand", href: "/brand", icon: User },
//   ],
// };

// Finance group hidden — Finance Command page not built yet
// export const financeNavigation: NavGroup = {
//   label: "Finance",
//   items: [
//     { label: "Finance Command", href: "/finance", icon: DollarSign },
//   ],
// };

export const settingsItem: NavItem = {
  label: "Settings",
  href: "/settings",
  icon: Settings,
};
/**
 * Student workspaces (ADR 0001): Study (courses and assignments) plus the
 * shared modules. Same pages, same look; only the menu differs.
 */
export const studentNavigation: NavGroup[] = [
  {
    label: "Overview",
    items: [{ label: "Home", href: "/dashboard", icon: Home, primary: true }],
  },
  {
    label: "Study",
    items: [
      { label: "Study", href: "/study", icon: GraduationCap },
      { label: "Group projects", href: "/projects", icon: FolderKanban },
      { label: "Tasks", href: "/tasks", icon: ListChecks },
      { label: "Activity", href: "/activity", icon: Activity },
      { label: "Calendar", href: "/calendar", icon: Calendar },
      { label: "Notes", href: "/documents", icon: FileText },
      { label: "Whiteboards", href: "/boards", icon: PenTool },
      { label: "AI assistant", href: "/automation", icon: Bot },
      { label: "Bots", href: "/bots", icon: Wand2 },
    ],
  },
];

/** Collapsed sidebar groups are kept by label; toggling adds or removes one. */
export function toggleGroup(closed: string[], label: string): string[] {
  return closed.includes(label) ? closed.filter((l) => l !== label) : [...closed, label];
}

/** A group is open unless closed, and always open while it holds the current page. */
export function isGroupOpen(closed: string[], group: { label: string; items: { href: string }[] }, pathname: string): boolean {
  return !closed.includes(group.label) || group.items.some((i) => i.href === pathname);
}

/** The menu for a workspace mode. Work (and unknown, while loading) keeps the original menu. */
export function navigationFor(mode: "WORK" | "STUDENT" | null | undefined): NavGroup[] {
  return mode === "STUDENT" ? studentNavigation : navigation;
}
