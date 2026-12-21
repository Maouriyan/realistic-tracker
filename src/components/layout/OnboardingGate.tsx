import { useEffect } from "react";
import { Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useRows } from "@/data/hooks";

/**
 * Root route component. Sends first-time users to /welcome and onboarded users away from it.
 * Settings load asynchronously, so this is a component gate, not a router `beforeLoad`.
 */
export function OnboardingGate() {
  const { data, isLoading } = useRows("settings");
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const navigate = useNavigate();
  const onboarded = data.some((r) => r.id === "settings" && r.onboarded);
  const onWelcome = pathname === "/welcome";
  const target = isLoading ? null : !onboarded && !onWelcome ? "/welcome" : onboarded && onWelcome ? "/dashboard" : null;

  useEffect(() => {
    if (target) void navigate({ to: target, replace: true });
  }, [target, navigate]);

  if (isLoading || target) return null;
  return <Outlet />;
}
