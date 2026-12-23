import { useEffect, useState } from "react";
import { Link, Outlet } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { SaveErrorBanner, SyncIndicator } from "@/artifact/SyncStatus";
import { BackupBanner } from "@/components/layout/BackupBanner";
import { APP_NAME, NAV_ITEMS } from "@/components/layout/nav";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/data/hooks";
import { IS_ARTIFACT } from "@/lib/platform";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

/** The app's mark: the same ring as the app icon. */
function Logo() {
  return (
    <svg viewBox="0 0 512 512" aria-hidden className="h-7 w-7 shrink-0">
      <rect width="512" height="512" rx="112.64" fill="var(--primary)" />
      <circle cx="256" cy="256" r="115.2" fill="none" stroke="var(--primary-foreground)" strokeWidth="46" />
      <circle cx="256" cy="256" r="38.4" fill="var(--primary-foreground)" />
    </svg>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          className="group/nav flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          activeProps={{ className: "bg-sidebar-accent !text-sidebar-accent-foreground" }}
        >
          <item.icon aria-hidden className="h-4 w-4 shrink-0 opacity-70 group-hover/nav:opacity-100" />
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/** Applies settings.theme to <html>; "system" follows the device and updates live. */
function useTheme() {
  const theme = useSettings()?.theme;
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme !== "system") {
      root.classList.toggle("dark", theme === "dark");
      return;
    }
    const query = typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;
    const apply = () => root.classList.toggle("dark", query?.matches ?? false);
    apply();
    query?.addEventListener("change", apply);
    return () => query?.removeEventListener("change", apply);
  }, [theme]);
}

export function AppShell() {
  const [menuOpen, setMenuOpen] = useState(false);
  useTheme();
  const appName = useSettings()?.appName ?? APP_NAME;
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-56 shrink-0 flex-col gap-6 border-r border-sidebar-border bg-sidebar p-4 md:flex">
        <div className="flex items-center gap-2.5 px-2 text-base font-semibold tracking-tight">
          <Logo />
          <span className="truncate">{appName}</span>
        </div>
        <NavLinks />
        {IS_ARTIFACT && (
          <div className="mt-auto px-2">
            <SyncIndicator />
          </div>
        )}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-2 border-b border-border p-3 md:hidden">
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Open menu">
                <Menu />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 bg-sidebar">
              <SheetTitle>{appName}</SheetTitle>
              <SheetDescription className="sr-only">Navigate between pages</SheetDescription>
              <div className="mt-4">
                <NavLinks onNavigate={() => setMenuOpen(false)} />
              </div>
            </SheetContent>
          </Sheet>
          <Logo />
          <span className="font-semibold">{appName}</span>
          {IS_ARTIFACT && (
            <div className="ml-auto">
              <SyncIndicator compact />
            </div>
          )}
        </header>
        <main className="flex-1 p-4 md:p-6">
          {IS_ARTIFACT && <SaveErrorBanner />}
          <BackupBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
