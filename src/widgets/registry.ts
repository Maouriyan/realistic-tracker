import type { ComponentType } from "react";
import {
  CalendarClock, Clock, CreditCard, Flame, HandCoins, Heart, Hourglass, Landmark, ListChecks, NotebookPen,
  Quote as QuoteIcon, Timer, Wallet, type LucideIcon,
} from "lucide-react";
import type { Row } from "@/data/schema";
import { Accounts } from "./Accounts";
import { Balance } from "./Balance";
import { Clock as ClockWidget } from "./Clock";
import { HabitStreaks } from "./HabitStreaks";
import { MoodToday } from "./MoodToday";
import { NowNext } from "./NowNext";
import { OwedToMe } from "./OwedToMe";
import { Pomodoro } from "./Pomodoro";
import { QuickNotes } from "./QuickNotes";
import { Quote } from "./Quote";
import { Spending } from "./Spending";
import { TimeStrip } from "./TimeStrip";
import { WeeklyTop3 } from "./WeeklyTop3";

export type Breakpoint = "lg" | "md" | "sm" | "xs";
export type StoredLayouts = Row<"dashboardLayout">["layouts"];
export type LayoutBox = StoredLayouts["lg"][number];

/** Minimum container widths in px (the grid measures its own box, not the window). */
export const BREAKPOINTS: Record<Breakpoint, number> = { lg: 1000, md: 720, sm: 480, xs: 0 };
export const COLS: Record<Breakpoint, number> = { lg: 12, md: 8, sm: 4, xs: 1 };
export const BREAKPOINT_NAMES = Object.keys(BREAKPOINTS) as Breakpoint[];

export interface WidgetDef {
  key: string;
  title: string;
  icon: LucideIcon;
  component: ComponentType;
  defaultLayout: { x: number; y: number; w: number; h: number };
  /** Height in narrow (stacked) layouts, when the widget needs more room there than in the wide one. */
  narrowH?: number;
}

const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/**
 * Order matters: narrower breakpoints stack the widgets in this order, most glanceable first.
 * The wide (lg) layout is four bands with no gaps, sized to fit one 1440×900 screen:
 * the time and money at a glance, today's hours, the lists, then focus tools.
 */
export const WIDGETS: WidgetDef[] = [
  { key: "Clock", title: "Clock", icon: Clock, component: ClockWidget, defaultLayout: at(0, 0, 3, 3) },
  { key: "NowNext", title: "Now & next", icon: CalendarClock, component: NowNext, defaultLayout: at(3, 0, 3, 3) },
  { key: "Spending", title: "Spending", icon: Wallet, component: Spending, defaultLayout: at(6, 0, 3, 3) },
  { key: "Balance", title: "Balance", icon: Landmark, component: Balance, defaultLayout: at(9, 0, 3, 3) },
  { key: "TimeStrip", title: "Today's time strip", icon: Hourglass, component: TimeStrip, defaultLayout: at(0, 3, 6, 3) },
  { key: "MoodToday", title: "Mood today", icon: Heart, component: MoodToday, defaultLayout: at(6, 3, 3, 3) },
  { key: "Quote", title: "Quote", icon: QuoteIcon, component: Quote, defaultLayout: at(9, 3, 3, 3) },
  { key: "OwedToMe", title: "Owed to me", icon: HandCoins, component: OwedToMe, defaultLayout: at(0, 6, 3, 5) },
  { key: "Accounts", title: "Accounts", icon: CreditCard, component: Accounts, defaultLayout: at(3, 6, 3, 5) },
  { key: "HabitStreaks", title: "Habit streaks", icon: Flame, component: HabitStreaks, defaultLayout: at(6, 6, 3, 5) },
  { key: "WeeklyTop3", title: "Weekly top 3", icon: ListChecks, component: WeeklyTop3, defaultLayout: at(9, 6, 3, 5) },
  { key: "Pomodoro", title: "Pomodoro", icon: Timer, component: Pomodoro, defaultLayout: at(0, 11, 6, 3), narrowH: 5 },
  { key: "QuickNotes", title: "Quick notes", icon: NotebookPen, component: QuickNotes, defaultLayout: at(6, 11, 6, 3) },
];

/**
 * Narrow breakpoints: a masonry of equal columns. Each widget, in registry order, goes into the
 * column that is currently shortest (the leftmost on a tie), so the columns never leave gaps.
 */
function masonry(cols: number, span: number): LayoutBox[] {
  const columns = Math.max(1, Math.floor(cols / span));
  const width = Math.min(span, cols);
  const heights = Array.from({ length: columns }, () => 0);
  return WIDGETS.map((w) => {
    const c = heights.indexOf(Math.min(...heights));
    const h = w.narrowH ?? w.defaultLayout.h;
    const box = { i: w.key, x: c * width, y: heights[c]!, w: width, h };
    heights[c]! += h;
    return box;
  });
}

export function defaultLayouts(): StoredLayouts {
  return {
    lg: WIDGETS.map((w) => ({ i: w.key, ...w.defaultLayout })),
    md: masonry(COLS.md, 4),
    sm: masonry(COLS.sm, 2),
    xs: masonry(COLS.xs, 1),
  };
}
