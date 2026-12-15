import {
  Bot,
  Bug,
  CirclePlay,
  Copyright,
  FileChartColumn,
  FileSpreadsheet,
  FolderKanban,
  History,
  LayoutDashboard,
  ListChecks,
  Settings,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

export const NAV_SECTIONS: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { href: "/", label: "Dashboard", icon: LayoutDashboard },
      { href: "/projects", label: "Projects", icon: FolderKanban },
      { href: "/test-runs", label: "Test Runs", icon: CirclePlay },
      { href: "/test-cases", label: "Test Cases", icon: ListChecks },
      { href: "/ai-workspace", label: "AI QA Workspace", icon: Bot },
      { href: "/external-test-cases", label: "External Test Case Testing", icon: FileSpreadsheet },
      { href: "/bugs", label: "Bugs", icon: Bug },
      { href: "/reports", label: "Reports", icon: FileChartColumn },
      { href: "/history", label: "History", icon: History },
    ],
  },
  {
    label: "System",
    items: [
      { href: "/settings", label: "Settings", icon: Settings },
      { href: "/copyright", label: "Copyright & IP", icon: Copyright },
    ],
  },
];

export function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
