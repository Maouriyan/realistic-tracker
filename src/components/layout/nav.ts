import { BookOpen, CalendarDays, CalendarRange, ChartColumn, LayoutDashboard, Settings, Sun, Wallet } from "lucide-react";

export const APP_NAME = "Realistic Tracker";

export const NAV_ITEMS = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { to: "/day", label: "Day", icon: Sun },
  { to: "/week", label: "Week", icon: CalendarRange },
  { to: "/calendar", label: "Calendar", icon: CalendarDays },
  { to: "/journal", label: "Journal", icon: BookOpen },
  { to: "/money", label: "Money", icon: Wallet },
  { to: "/reports", label: "Reports", icon: ChartColumn },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;
