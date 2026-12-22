import { useCallback, useEffect, useRef, useState } from "react";
import { Responsive, useContainerWidth, type Layout, type ResponsiveLayouts } from "react-grid-layout";
import { LayoutGrid, RotateCcw, X, type LucideIcon } from "lucide-react";
import { OverdueBanner } from "@/components/layout/OverdueBanner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFormatters } from "@/data/hooks";
import { toDateStr } from "@/lib/dates";
import { useNow } from "@/widgets/useNow";
import type { StorageAdapter } from "@/data/adapter";
import { useAdapter, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import type { Row } from "@/data/schema";
import {
  BREAKPOINTS, BREAKPOINT_NAMES, COLS, WIDGETS, defaultLayouts, type LayoutBox, type StoredLayouts,
} from "@/widgets/registry";

const SAVE_DELAY_MS = 800;
const ROW_HEIGHT = 42;
const MARGIN = [14, 14] as const;
// Side padding lines the cards up with the header; less above and below so the default fits one screen.
const PADDING = [14, 6] as const;

type State = { layouts: StoredLayouts; hidden: string[] };

const order = new Map(WIDGETS.map((w, i) => [w.key, i]));
const known = (key: string) => order.has(key);
const box = (b: LayoutBox): LayoutBox => ({ i: b.i, x: b.x, y: b.y, w: b.w, h: b.h });
const inRegistryOrder = (items: LayoutBox[]) => [...items].sort((x, y) => order.get(x.i)! - order.get(y.i)!);

/** The saved state, repaired: unknown widgets dropped, widgets it never heard of given their default box. */
function resolve(stored: Row<"dashboardLayout"> | undefined): State {
  const defaults = defaultLayouts();
  const layouts = {} as StoredLayouts;
  for (const bp of BREAKPOINT_NAMES) {
    const kept = (stored?.layouts[bp] ?? []).filter((b) => known(b.i)).map(box);
    const have = new Set(kept.map((b) => b.i));
    layouts[bp] = inRegistryOrder([...kept, ...defaults[bp].filter((b) => !have.has(b.i))]);
  }
  return { layouts, hidden: (stored?.hidden ?? []).filter(known) };
}

const sameState = (a: State, b: State) => JSON.stringify(a) === JSON.stringify(b);

async function saveState(a: StorageAdapter, state: State) {
  const old = await a.get("dashboardLayout", "layout");
  const at = new Date().toISOString();
  await a.put("dashboardLayout", { id: "layout", createdAt: old?.createdAt ?? at, updatedAt: at, ...state });
}

/**
 * Saves the latest state 800 ms after the last change, so a drag is one write, not one per frame.
 * Anything unsaved is written at once when the tab is hidden or the page is left.
 */
function useDebouncedSave(a: StorageAdapter) {
  const pending = useRef<State | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const flush = useCallback(() => {
    clearTimeout(timer.current);
    const state = pending.current;
    pending.current = null;
    if (state) void runWrite("your dashboard layout", () => saveState(a, state));
  }, [a]);

  const schedule = useCallback(
    (state: State) => {
      pending.current = state;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [flush]);

  return schedule;
}

function Frame({ title, icon: Icon, onHide, children }: { title: string; icon: LucideIcon; onHide: () => void; children: React.ReactNode }) {
  return (
    <section
      aria-label={title}
      className="group flex h-full flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-shadow hover:shadow-md"
    >
      <header className="widget-drag flex h-9 shrink-0 cursor-grab items-center gap-2 pl-4 pr-1 active:cursor-grabbing">
        <Icon aria-hidden className="h-4 w-4 shrink-0 text-primary" />
        <h2 className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h2>
        <Button
          variant="ghost" size="icon" aria-label={`Hide ${title}`} onClick={onHide}
          className="widget-nodrag widget-hide ml-auto h-9 w-9 shrink-0 text-muted-foreground"
        >
          <X />
        </Button>
      </header>
      <div className="widget-nodrag @container min-h-0 flex-1 overflow-auto px-4 pb-3">{children}</div>
    </section>
  );
}

function greeting(hour: number) {
  if (hour < 5) return "Good night";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function Header({ hidden, onToggle, onReset }: { hidden: string[]; onToggle: (key: string, show: boolean) => void; onReset: () => void }) {
  const fmt = useFormatters();
  const now = useNow(60_000);
  const today = toDateStr(now);
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="sr-only">Dashboard</h1>
        <p className="text-sm text-muted-foreground">{fmt.weekday(today)}, {fmt.date(today, "long")}</p>
        <p className="text-2xl font-semibold tracking-tight">{greeting(now.getHours())}</p>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-10">
            <LayoutGrid /> Customize
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuLabel>Show on the dashboard</DropdownMenuLabel>
          {WIDGETS.map((w) => (
            <DropdownMenuCheckboxItem
              key={w.key}
              checked={!hidden.includes(w.key)}
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) => onToggle(w.key, on === true)}
            >
              {w.title}
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <p className="px-2 py-1.5 text-xs text-muted-foreground">Drag a card by its title to move it. Drag its bottom-right corner to resize it.</p>
          <DropdownMenuItem onSelect={onReset}>
            <RotateCcw /> Reset layout
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}

function Grid({ stored }: { stored: Row<"dashboardLayout"> | undefined }) {
  const a = useAdapter();
  const schedule = useDebouncedSave(a);
  const { width, containerRef, mounted } = useContainerWidth();
  const [state, setState] = useState<State>(() => resolve(stored));
  const latest = useRef(state);

  const update = useCallback(
    (next: State) => {
      if (sameState(next, latest.current)) return;
      latest.current = next;
      setState(next);
      schedule(next);
    },
    [schedule],
  );

  const onLayoutChange = (_current: Layout, all: ResponsiveLayouts) => {
    const layouts = {} as StoredLayouts;
    for (const bp of BREAKPOINT_NAMES) {
      const reported = (all[bp] ?? []).filter((b) => known(b.i)).map(box);
      const seen = new Set(reported.map((b) => b.i));
      // Hidden widgets are not in the grid; keep their boxes so they return where they were.
      layouts[bp] = inRegistryOrder([...reported, ...latest.current.layouts[bp].filter((b) => !seen.has(b.i))]);
    }
    update({ layouts, hidden: latest.current.hidden });
  };

  const hide = (key: string) => update({ layouts: latest.current.layouts, hidden: [...latest.current.hidden, key] });
  const show = (key: string) => update({ layouts: latest.current.layouts, hidden: latest.current.hidden.filter((k) => k !== key) });
  const reset = () => update({ layouts: defaultLayouts(), hidden: [] });

  const shown = WIDGETS.filter((w) => !state.hidden.includes(w.key));
  const visibleLayouts = Object.fromEntries(
    BREAKPOINT_NAMES.map((bp) => [bp, state.layouts[bp].filter((b) => !state.hidden.includes(b.i))]),
  ) as ResponsiveLayouts;

  return (
    <div className="space-y-3">
      <Header hidden={state.hidden} onToggle={(key, on) => (on ? show(key) : hide(key))} onReset={reset} />
      <OverdueBanner />
      {shown.length === 0 && (
        <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
          Every card is hidden. Choose some under <span className="font-medium text-foreground">Customize</span>.
        </p>
      )}
      <div ref={containerRef} className="-mx-3.5">
        {mounted && (
          <Responsive
            width={width}
            breakpoints={BREAKPOINTS}
            cols={COLS}
            layouts={visibleLayouts}
            rowHeight={ROW_HEIGHT}
            margin={MARGIN}
            containerPadding={PADDING}
            dragConfig={{ handle: ".widget-drag", cancel: ".widget-nodrag", allowMobileScroll: true }}
            onLayoutChange={onLayoutChange}
          >
            {shown.map((w) => (
              <div key={w.key}>
                <Frame title={w.title} icon={w.icon} onHide={() => hide(w.key)}>
                  <w.component />
                </Frame>
              </div>
            ))}
          </Responsive>
        )}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { data, isLoading } = useRows("dashboardLayout");
  return (
    <div className="mx-auto max-w-[1600px]">
      {!isLoading && <Grid stored={data.find((r) => r.id === "layout")} />}
    </div>
  );
}
