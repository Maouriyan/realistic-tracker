import { useCallback, useEffect, useRef, useState } from "react";
import { Responsive, useContainerWidth, type Layout, type ResponsiveLayouts } from "react-grid-layout";
import { Plus, X } from "lucide-react";
import { OverdueBanner } from "@/components/layout/OverdueBanner";
import { Button } from "@/components/ui/button";
import type { StorageAdapter } from "@/data/adapter";
import { useAdapter, useRows } from "@/data/hooks";
import { runWrite } from "@/data/mutate";
import type { Row } from "@/data/schema";
import {
  BREAKPOINTS, BREAKPOINT_NAMES, COLS, WIDGETS, defaultLayouts, type LayoutBox, type StoredLayouts,
} from "@/widgets/registry";

const SAVE_DELAY_MS = 800;
const ROW_HEIGHT = 80;
const MARGIN = [12, 12] as const;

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

function Frame({ title, onHide, children }: { title: string; onHide: () => void; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex h-full flex-col overflow-hidden rounded-lg border bg-card text-card-foreground">
      <header className="widget-drag flex shrink-0 cursor-grab items-center justify-between gap-2 border-b pl-3 active:cursor-grabbing">
        <h2 className="truncate text-sm font-medium">{title}</h2>
        <Button variant="ghost" size="icon" className="widget-nodrag h-10 w-10 shrink-0" aria-label={`Hide ${title}`} onClick={onHide}>
          <X />
        </Button>
      </header>
      <div className="widget-nodrag min-h-0 flex-1 overflow-auto p-3">{children}</div>
    </section>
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

  const shown = WIDGETS.filter((w) => !state.hidden.includes(w.key));
  const hiddenWidgets = WIDGETS.filter((w) => state.hidden.includes(w.key));
  const visibleLayouts = Object.fromEntries(
    BREAKPOINT_NAMES.map((bp) => [bp, state.layouts[bp].filter((b) => !state.hidden.includes(b.i))]),
  ) as ResponsiveLayouts;

  return (
    <div className="space-y-3">
      {hiddenWidgets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Hidden widgets">
          <span className="text-sm text-muted-foreground">Hidden:</span>
          {hiddenWidgets.map((w) => (
            <Button key={w.key} variant="outline" size="sm" className="h-10" aria-label={`Show ${w.title}`} onClick={() => show(w.key)}>
              <Plus /> {w.title}
            </Button>
          ))}
        </div>
      )}
      <div ref={containerRef}>
        {mounted && (
          <Responsive
            width={width}
            breakpoints={BREAKPOINTS}
            cols={COLS}
            layouts={visibleLayouts}
            rowHeight={ROW_HEIGHT}
            margin={MARGIN}
            dragConfig={{ handle: ".widget-drag", cancel: ".widget-nodrag", allowMobileScroll: true }}
            onLayoutChange={onLayoutChange}
          >
            {shown.map((w) => (
              <div key={w.key}>
                <Frame title={w.title} onHide={() => hide(w.key)}>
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
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <OverdueBanner />
      {!isLoading && <Grid stored={data.find((r) => r.id === "layout")} />}
    </div>
  );
}
