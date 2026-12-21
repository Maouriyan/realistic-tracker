import type { ComponentType } from "react";
import type { Row } from "@/data/schema";
import { Accounts } from "./Accounts";
import { Balance } from "./Balance";
import { Clock } from "./Clock";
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
  component: ComponentType;
  defaultLayout: { x: number; y: number; w: number; h: number };
}

const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

/** Order matters: narrower breakpoints stack the widgets in this order. */
export const WIDGETS: WidgetDef[] = [
  { key: "Clock", title: "Clock", component: Clock, defaultLayout: at(0, 0, 3, 2) },
  { key: "NowNext", title: "Now & next", component: NowNext, defaultLayout: at(3, 0, 3, 2) },
  { key: "Pomodoro", title: "Pomodoro", component: Pomodoro, defaultLayout: at(6, 0, 3, 3) },
  { key: "Quote", title: "Quote", component: Quote, defaultLayout: at(9, 0, 3, 3) },
  { key: "TimeStrip", title: "Today's time strip", component: TimeStrip, defaultLayout: at(0, 2, 6, 2) },
  { key: "Spending", title: "Spending", component: Spending, defaultLayout: at(0, 4, 4, 3) },
  { key: "Balance", title: "Balance", component: Balance, defaultLayout: at(4, 4, 4, 3) },
  { key: "OwedToMe", title: "Owed to me", component: OwedToMe, defaultLayout: at(8, 3, 4, 5) },
  { key: "WeeklyTop3", title: "Weekly top 3", component: WeeklyTop3, defaultLayout: at(0, 7, 4, 3) },
  { key: "QuickNotes", title: "Quick notes", component: QuickNotes, defaultLayout: at(4, 7, 4, 3) },
  { key: "Accounts", title: "Accounts", component: Accounts, defaultLayout: at(8, 8, 4, 3) },
  { key: "MoodToday", title: "Mood today", component: MoodToday, defaultLayout: at(0, 10, 4, 2) },
  { key: "HabitStreaks", title: "Habit streaks", component: HabitStreaks, defaultLayout: at(4, 10, 4, 3) },
];

/** Narrow breakpoints: the widgets in registry order, left to right, wrapping, each at most `cols` wide. */
function flow(cols: number): LayoutBox[] {
  let x = 0;
  let y = 0;
  let rowH = 0;
  return WIDGETS.map((w) => {
    const width = Math.min(w.defaultLayout.w, cols);
    if (x + width > cols) {
      x = 0;
      y += rowH;
      rowH = 0;
    }
    const box = { i: w.key, x, y, w: width, h: w.defaultLayout.h };
    x += width;
    rowH = Math.max(rowH, w.defaultLayout.h);
    return box;
  });
}

export function defaultLayouts(): StoredLayouts {
  return {
    lg: WIDGETS.map((w) => ({ i: w.key, ...w.defaultLayout })),
    md: flow(COLS.md),
    sm: flow(COLS.sm),
    xs: flow(COLS.xs),
  };
}
