import { useEffect, useState } from "react";
import { Link, Outlet } from "@tanstack/react-router";
import { Menu } from "lucide-react";
import { BackupBanner } from "@/components/layout/BackupBanner";
import { APP_NAME, NAV_ITEMS } from "@/components/layout/nav";
import { Button } from "@/components/ui/button";
import { useSettings } from "@/data/hooks";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => (
        <Link
          key={item.to}
          to={item.to}
          onClick={onNavigate}
          className="rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent"
          activeProps={{ className: "bg-sidebar-accent text-sidebar-accent-foreground" }}
        >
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
        <div className="px-3 text-base font-semibold">{appName}</div>
        <NavLinks />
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
          <span className="font-semibold">{appName}</span>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <BackupBanner />
          <Outlet />
        </main>
      </div>
    </div>
  );
}
