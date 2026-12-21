import { describe, expect, it } from "vitest";
import { BREAKPOINTS, COLS, WIDGETS, defaultLayouts } from "@/widgets/registry";

describe("widget registry", () => {
  it("13 widgets, unique keys, every lg layout fits 12 cols", () => {
    expect(WIDGETS).toHaveLength(13);
    expect(new Set(WIDGETS.map((w) => w.key)).size).toBe(13);
    for (const w of WIDGETS) {
      const { x, y, w: width, h } = w.defaultLayout;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(width).toBeGreaterThan(0);
      expect(h).toBeGreaterThan(0);
      expect(x + width).toBeLessThanOrEqual(12);
    }
  });

  it("no two default lg widgets overlap", () => {
    const boxes = WIDGETS.map((w) => w.defaultLayout);
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }),
    );
  });

  it("breakpoints lg/md/sm/xs have 12/8/4/1 columns", () => {
    expect(Object.keys(BREAKPOINTS)).toEqual(["lg", "md", "sm", "xs"]);
    expect(COLS).toEqual({ lg: 12, md: 8, sm: 4, xs: 1 });
  });

  it("default layouts give every widget a box that fits each breakpoint", () => {
    const layouts = defaultLayouts();
    for (const bp of ["lg", "md", "sm", "xs"] as const) {
      expect(layouts[bp].map((i) => i.i).sort()).toEqual(WIDGETS.map((w) => w.key).sort());
      for (const item of layouts[bp]) expect(item.x + item.w).toBeLessThanOrEqual(COLS[bp]);
    }
  });
});
