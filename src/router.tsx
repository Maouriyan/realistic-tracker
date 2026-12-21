import {
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  type RouterHistory,
} from "@tanstack/react-router";
import { isValidDateStr } from "@/lib/dates";
import { AppShell } from "@/components/layout/AppShell";
import { OnboardingGate } from "@/components/layout/OnboardingGate";
import DashboardPage from "@/pages/Dashboard";
import DayPage from "@/pages/Day";
import WeekPage from "@/pages/Week";
import CalendarPage from "@/pages/Calendar";
import JournalPage from "@/pages/Journal";
import MoneyPage from "@/pages/Money";
import ReportsPage from "@/pages/Reports";
import SettingsPage from "@/pages/Settings";
import OnboardingPage from "@/pages/Onboarding";

export type DateSearch = { date?: string };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function validateDateSearch(search: Record<string, unknown>): DateSearch {
  return typeof search.date === "string" && DATE_RE.test(search.date) && isValidDateStr(search.date) ? { date: search.date } : {};
}

export type MoneySearch = { section?: "owed" };

function validateMoneySearch(search: Record<string, unknown>): MoneySearch {
  return search.section === "owed" ? { section: "owed" } : {};
}

const rootRoute = createRootRoute({ component: OnboardingGate });

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/dashboard" });
  },
});

/** Pathless layout route: every page except /welcome renders inside the sidebar shell. */
const shellRoute = createRoute({ getParentRoute: () => rootRoute, id: "shell", component: AppShell });

const welcomeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/welcome", component: OnboardingPage });

const page = <P extends string>(path: P, component: () => React.JSX.Element, withDate = false) =>
  createRoute({
    getParentRoute: () => shellRoute,
    path,
    component,
    ...(withDate ? { validateSearch: validateDateSearch } : {}),
  });

const moneyRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: "/money",
  component: MoneyPage,
  validateSearch: validateMoneySearch,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  welcomeRoute,
  shellRoute.addChildren([
    page("/dashboard", DashboardPage),
    page("/day", DayPage, true),
    page("/week", WeekPage, true),
    page("/calendar", CalendarPage, true),
    page("/journal", JournalPage),
    moneyRoute,
    page("/reports", ReportsPage),
    page("/settings", SettingsPage),
  ]),
]);

export function createAppRouter(history: RouterHistory = createHashHistory()) {
  return createRouter({ routeTree, history });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
