import {
  Target,
  GitBranch,
  AlertTriangle,
  Home,
  Settings,
  Mail,
  FolderKanban,
  Calendar,
  Video,
  MessageSquare,
  Bot,
  Users,
  FileText,
  GraduationCap,
  ListChecks,
  ClipboardCheck,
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
      { label: "Inbox", href: "/inbox", icon: Mail },
      { label: "Review", href: "/review", icon: ClipboardCheck },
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

export const settingsItem: NavItem = {
  label: "Settings",
  href: "/settings",
  icon: Settings,
};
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

export function toggleGroup(closed: string[], label: string): string[] {
  return closed.includes(label) ? closed.filter((l) => l !== label) : [...closed, label];
}

export function isGroupOpen(closed: string[], group: { label: string; items: { href: string }[] }, pathname: string): boolean {
  return !closed.includes(group.label) || group.items.some((i) => i.href === pathname);
}

export function navigationFor(mode: "WORK" | "STUDENT" | null | undefined): NavGroup[] {
  return mode === "STUDENT" ? studentNavigation : navigation;
}
